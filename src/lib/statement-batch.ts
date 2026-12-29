import { z } from 'zod';
import { normalizeTransactionTime, validEntryDate } from './entry-time';
import { lineItemsSchema } from './line-items';
import { requiresVerification } from './verification';
import { reconcileStatement, type StatementRecord } from './statement-reconciliation';
import type { Draft } from '@/components/DraftReview';

export const batchLine = z.object({
  id: z.string().uuid(),
  kind: z.enum(['income', 'expense', 'transfer', 'refund']),
  amount: z.number().int().nonnegative().max(100000000000),
  date: z.string().max(10),
  payee: z.string().max(120).default(''),
  title: z.string().max(80).default(''),
  accountId: z.union([z.string().uuid(), z.literal('')]).default(''),
  targetId: z.string().uuid().nullish(),
  category: z.string().max(60).default(''),
  product: z.string().max(160).default(''),
  note: z.string().max(2000).default(''),
  platform: z.string().max(40).default(''),
  orderId: z.string().max(200).default(''),
  externalId: z
    .string()
    .max(200)
    .nullish()
    .transform(v => v || ''),
  occurredAt: z.preprocess(normalizeTransactionTime, z.string()),
  refundOf: z.string().uuid().nullish(),
  source: z.string().max(200).default(''),
  status: z.string().max(40).default('unknown'),
  lineItems: lineItemsSchema,
  verificationReason: z.string().max(500).default(''),
});
export type BatchEntry = z.infer<typeof batchLine>;
export type Candidate = Pick<
  StatementRecord,
  | 'id'
  | 'amount'
  | 'kind'
  | 'date'
  | 'payee'
  | 'occurredAt'
  | 'orderId'
  | 'externalId'
  | 'platform'
  | 'title'
  | 'version'
>;
export type BatchItem = {
  line: BatchEntry;
  original?: BatchEntry;
  issue: 'missing' | 'duplicate' | 'conflict' | 'invalid';
  reason: string;
  candidate?: Candidate;
  certain?: boolean;
  decision: 'pending' | 'create' | 'link' | 'ignore';
  linked?: Candidate;
  postedVersion?: number;
};
export type BatchSummary = ReturnType<typeof summarizeBatch>;
export type BatchInfo = {
  id: string;
  source: string;
  version: number;
  state: 'review' | 'posted' | 'reversed';
  updated_at: string;
  created_at: string;
  summary: BatchSummary;
};
export type StatementBatch = BatchInfo & { items: BatchItem[] };

export function summarizeBatch(items: BatchItem[]) {
  const summary = {
    total: items.length,
    pending: 0,
    create: 0,
    link: 0,
    ignore: 0,
    missing: 0,
    duplicate: 0,
    conflict: 0,
    invalid: 0,
    expense: 0,
    income: 0,
    refund: 0,
    transfer: 0,
    from: '',
    to: '',
  };
  for (const { line, decision, issue } of items) {
    summary[decision]++;
    summary[issue]++;
    if (decision === 'create') summary[line.kind] += line.amount;
    if (validEntryDate(line.date)) {
      if (!summary.from || line.date < summary.from) summary.from = line.date;
      if (line.date > summary.to) summary.to = line.date;
    }
  }
  return summary;
}

export function snapshot(row: StatementRecord): Candidate {
  const { id, amount, kind, date, payee, title, occurredAt, orderId, externalId, platform, version } = row;
  return { id, amount, kind, date, payee, title, occurredAt, orderId, externalId, platform, version };
}
export function readyToPost(d: Draft) {
  return (
    d.amount > 0 &&
    validEntryDate(d.date) &&
    !!d.accountId &&
    !!d.category.trim() &&
    (d.kind !== 'transfer' || (!!d.targetId && d.targetId !== d.accountId)) &&
    (!requiresVerification(d.lineItems || [], d.amount) || !!d.verificationReason?.trim())
  );
}
export function lowRisk(item: BatchItem) {
  return (
    item.issue === 'missing' &&
    item.line.status === 'paid' &&
    !item.original &&
    (item.line.kind === 'income' || item.line.kind === 'expense') &&
    readyToPost(item.line)
  );
}
export function reviewStatement(lines: BatchEntry[], ledger: StatementRecord[]) {
  const result = reconcileStatement(lines, ledger);
  const pairs = new Map(result.matched.map(r => [r.statement.id, r]));
  const conflicts = new Map(result.ambiguous.map(r => [r.statement.id, r]));
  const key = (r: StatementRecord) => [r.kind, r.amount, r.date].join('|');
  const groups = new Map<string, StatementRecord[]>();
  for (const row of ledger) {
    const k = key(row);
    const rows = groups.get(k) || [];
    rows.push(row);
    groups.set(k, rows);
  }
  const seen = new Set<string>();
  return lines.map((line): BatchItem => {
    const refs = [
      line.externalId && 'flow:' + line.externalId,
      line.orderId && 'order:' + line.kind + ':' + line.orderId,
      line.payee &&
        'shop:' + key(line) + ':' + line.payee.trim().toLowerCase() + ':' + line.occurredAt.slice(0, 5),
    ].filter(Boolean);
    const inBatch = refs.some(ref => seen.has(ref));
    for (const ref of refs) seen.add(ref);
    const conflict = conflicts.get(line.id),
      pair = pairs.get(line.id);
    const nearby = groups.get(key(line))?.find(other => {
      const time = normalizeTransactionTime(other.occurredAt);
      return (
        (!!time && time.slice(0, 5) === line.occurredAt.slice(0, 5)) ||
        (!!other.payee && other.payee.trim() === line.payee.trim())
      );
    });
    const row = pair?.ledger || conflict?.ledger || nearby;
    const base = { line, decision: 'pending' as const, candidate: row ? snapshot(row) : undefined };
    if (inBatch) return { ...base, issue: 'conflict', reason: '批次内可能重复，请分别核对' };
    if (conflict) return { ...base, issue: 'conflict', reason: conflict.reason };
    if (pair)
      return { ...base, issue: 'duplicate', reason: pair.reason, certain: pair.confidence === 'certain' };
    if (nearby) return { ...base, issue: 'conflict', reason: '其他支付渠道可能已记录同一笔交易' };
    if (!readyToPost(line)) return { ...base, issue: 'invalid', reason: '金额、日期、钱包或商品合计待核对' };
    return { ...base, issue: 'missing', reason: '未匹配到已有交易' };
  });
}
