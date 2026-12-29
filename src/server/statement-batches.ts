import { z } from 'zod';
import type { PoolClient } from 'pg';
import {
  batchLine,
  lowRisk,
  readyToPost,
  reviewStatement,
  snapshot,
  summarizeBatch,
  type BatchItem,
  type StatementBatch,
} from '@/lib/statement-batch';
import { db, transaction, lockBook, withConnection } from './db';
import { Failure, member, type User } from './access';
import { existingEntries } from './recognize';
import { insertEntry } from './ledger';
import { entry } from './model';
import { applyTransactionChange } from './transaction-changes';
import { claimBookVisibility } from './claim-visibility';

const id = z.string().uuid();
const version = z.number().int().positive();
const target = z.object({ id, version });
const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pending') }),
  z.object({ action: z.literal('create'), line: batchLine.optional() }),
  z.object({ action: z.literal('ignore') }),
  z.object({ action: z.literal('link'), target }),
]);
const command = z.discriminatedUnion('operation', [
  z.object({
    operation: z.literal('start'),
    id,
    source: z.string().trim().min(1).max(180),
    lines: z.array(batchLine).min(1).max(1000),
  }),
  target.extend({ operation: z.literal('decide'), line: id, change }),
  target.extend({
    operation: z.literal('batch'),
    choice: z.enum(['new', 'certain', 'ignore']),
    ids: z.array(id).min(1).max(1000),
  }),
  target.extend({ operation: z.literal('post') }),
  target.extend({ operation: z.literal('reverse') }),
]);
const info = 'id,source,state,summary,created_at,updated_at,version';
const ledgerFields = `t.id,t.kind,t.amount::float8 AS amount,to_char(t.date,'YYYY-MM-DD') AS date,t.payee,t.title,t.occurred_at AS "occurredAt",t.external_id AS "externalId",t.order_id AS "orderId",t.platform,t.version`;
export async function statements(book: string, user: User, params: URLSearchParams) {
  if (params.has('find')) {
    const find = z.string().trim().min(1).max(160).parse(params.get('find'));
    const rows = await db.query(
      `SELECT ${ledgerFields} FROM transactions t
      WHERE t.book_id=$1 AND NOT t.deleted AND ${claimBookVisibility()} AND
      (t.id::text=$2 OR position(lower($2) in lower(concat_ws(' ',t.payee,t.title,t.external_id,t.order_id,t.product,t.date::text)))>0)
      ORDER BY t.date DESC,t.created_at DESC,t.id LIMIT 30`,
      [book, find],
    );
    return rows.rows;
  }
  if (!params.has('id')) {
    const offset = z.coerce
      .number()
      .int()
      .nonnegative()
      .parse(params.get('offset') || '0');
    const rows = (
      await db.query(
        `SELECT ${info} FROM statement_batches WHERE user_id=$1 AND book_id=$2 ORDER BY updated_at DESC,id LIMIT 21 OFFSET $3`,
        [user.id, book, offset],
      )
    ).rows;
    return { items: rows.slice(0, 20), more: rows.length > 20 };
  }
  const batch = (
    await db.query<StatementBatch>(
      `SELECT ${info},items FROM statement_batches WHERE id=$1 AND user_id=$2 AND book_id=$3`,
      [id.parse(params.get('id')), user.id, book],
    )
  ).rows[0];
  if (!batch) throw new Failure('对账批次不存在', 404);
  return batch;
}

async function resolveTarget(c: PoolClient, book: string, ref: z.infer<typeof target>) {
  const row = (
    await c.query(
      `SELECT ${ledgerFields} FROM transactions t WHERE t.book_id=$1 AND t.id=$2 AND NOT t.deleted AND t.version=$3 AND ${claimBookVisibility()} FOR SHARE OF t`,
      [book, ref.id, ref.version],
    )
  ).rows[0];
  if (!row) throw new Failure('关联记录已变化，请重新选择', 409);
  return snapshot(row);
}

async function reverseBatch(c: PoolClient, book: string, user: string, items: BatchItem[]) {
  const entries = items
    .filter(i => i.decision === 'create')
    .sort((a, b) => Number(b.line.kind === 'refund') - Number(a.line.kind === 'refund'));
  if (!entries.length) throw new Failure('本批没有新增交易');
  const ids = entries.map(i => i.line.id);
  const linked = await c.query(
    `SELECT 1 FROM transactions t WHERE t.id=ANY($1::uuid[]) AND (
    t.book_id<>$2 OR t.created_by<>$3 OR t.deleted OR
    EXISTS(SELECT 1 FROM activity_entries a WHERE a.transaction_id=t.id) OR
    EXISTS(SELECT 1 FROM transaction_receipts r WHERE r.transaction_id=t.id) OR
    EXISTS(SELECT 1 FROM expense_allocations a WHERE a.transaction_id=t.id) OR
    EXISTS(SELECT 1 FROM cost_source_claims s WHERE s.transaction_id=t.id) OR
    EXISTS(SELECT 1 FROM installment_plans p WHERE p.event_id=COALESCE(t.event_id,t.id)) OR
    EXISTS(SELECT 1 FROM expense_claims e WHERE e.event_id=COALESCE(t.event_id,t.id) AND e.status IN ('pending','accepted')) OR
    EXISTS(SELECT 1 FROM transactions copy WHERE copy.id<>t.id AND NOT copy.deleted AND COALESCE(copy.event_id,copy.id)=COALESCE(t.event_id,t.id))
  ) LIMIT 1`,
    [ids, book, user],
  );
  if (linked.rowCount) throw new Failure('批次中的交易发生变化或已关联其他记录，无法整批撤销', 409);
  for (const row of entries)
    await applyTransactionChange(c, book, user, {
      operation: 'delete',
      transactionId: row.line.id,
      version: row.postedVersion,
    });
}

export async function changeStatement(book: string, user: User, body: unknown) {
  const b = command.parse(body);
  return transaction(c =>
    withConnection(c, async () => {
      await lockBook(c, book);
      await member(book, user, true);
      const current = (
        await c.query<StatementBatch>(
          `SELECT ${info},items FROM statement_batches WHERE id=$1 AND user_id=$2 AND book_id=$3 FOR UPDATE`,
          [b.id, user.id, book],
        )
      ).rows[0];
      if (b.operation === 'start') {
        if (current) return current;
        if (new Set(b.lines.map(r => r.id)).size !== b.lines.length) throw new Failure('批次含重复行标识');
        const ledger = await existingEntries(book, b.lines);
        const items = reviewStatement(b.lines, ledger);
        return (
          await c.query<StatementBatch>(
            `INSERT INTO statement_batches(id,user_id,book_id,source,summary,items) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${info},items`,
            [b.id, user.id, book, b.source, summarizeBatch(items), JSON.stringify(items)],
          )
        ).rows[0];
      }
      if (!current) throw new Failure('对账批次不存在', 404);
      if (current.version !== b.version) throw new Failure('对账进度已更新，请重新读取', 409);
      const items = current.items;
      let state = current.state;
      if (b.operation === 'reverse') {
        if (state !== 'posted') throw new Failure('只能撤销已入账的批次', 409);
        await reverseBatch(c, book, user.id, items);
        state = 'reversed';
      } else {
        if (state !== 'review') throw new Failure('本批对账已经结束', 409);
        if (b.operation === 'decide') {
          const item = items.find(r => r.line.id === b.line);
          if (!item) throw new Failure('未找到此行', 404);
          const d = b.change;
          if (d.action === 'create') {
            if (d.line) {
              if (d.line.id !== b.line) throw new Failure('不可替换账单行标识');
              item.original ??= item.line;
              item.line = d.line;
            }
            if (!readyToPost(item.line)) throw new Failure('请先补全草稿');
            entry.parse(item.line);
          }
          if (d.action === 'link') {
            const ledger = await resolveTarget(c, book, d.target);
            if (ledger.kind !== item.line.kind) throw new Failure('只能关联相同类型的交易');
            item.linked = ledger;
          } else delete item.linked;
          item.decision = d.action;
        } else if (b.operation === 'batch') {
          const ids = new Set(b.ids);
          const selected = items.filter(i => ids.has(i.line.id));
          if (
            !selected.length ||
            selected.length !== ids.size ||
            selected.some(i => i.decision !== 'pending')
          )
            throw new Failure('请选择尚未处理的记录');
          for (const item of selected) {
            if (b.choice === 'ignore') item.decision = 'ignore';
            else if (b.choice === 'new' && lowRisk(item)) item.decision = 'create';
            else if (b.choice === 'certain' && item.certain && item.candidate?.version) {
              item.linked = await resolveTarget(c, book, {
                id: item.candidate.id,
                version: item.candidate.version,
              });
              item.decision = 'link';
            } else throw new Failure('该记录需要逐笔确认');
          }
        } else {
          if (items.some(i => i.decision === 'pending')) throw new Failure('请先处理所有待核对记录');
          for (const i of items)
            if (i.decision === 'link') await resolveTarget(c, book, target.parse(i.linked));
          const creates = items
            .filter(i => i.decision === 'create')
            .sort((a, b) => Number(a.line.kind === 'refund') - Number(b.line.kind === 'refund'));
          if (creates.length) {
            // Refuse a stale review when another device has since recorded a matching payment.
            const proposed = creates.map(i => i.line);
            const latest = reviewStatement(proposed, await existingEntries(book, proposed));
            for (const [index, item] of creates.entries()) {
              const candidate = latest[index].candidate;
              if (
                candidate &&
                (candidate.id !== item.candidate?.id || candidate.version !== item.candidate?.version)
              ) {
                throw new Failure('出现新的相似交易，请先重新核对', 409);
              }
              const line = entry.parse(item.line);
              if (!(await insertEntry(c, book, user.id, line)))
                throw new Failure('交易已存在，请改为关联或忽略', 409);
              item.postedVersion = (
                await c.query('SELECT version FROM transactions WHERE id=$1', [line.id])
              ).rows[0].version;
            }
          }
          state = 'posted';
        }
      }
      return (
        await c.query<StatementBatch>(
          `UPDATE statement_batches SET state=$1,items=$2,summary=$3,version=version+1,updated_at=now(),
      posted_at=CASE WHEN $1='posted' THEN now() ELSE posted_at END,
      reversed_at=CASE WHEN $1='reversed' THEN now() ELSE reversed_at END
      WHERE id=$4 AND user_id=$5 AND book_id=$6 RETURNING ${info},items`,
          [state, JSON.stringify(items), summarizeBatch(items), b.id, user.id, book],
        )
      ).rows[0];
    }),
  );
}
