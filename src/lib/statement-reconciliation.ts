import { normalizeTransactionTime } from './entry-time';
export type StatementRecord = {
  id: string;
  kind: string;
  amount: number;
  date: string;
  payee?: string;
  title?: string;
  product?: string;
  platform?: string;
  orderId?: string;
  externalId?: string;
  occurredAt?: string;
  version?: number;
  [key: string]: unknown;
};
export type ReconciliationPair = {
  statement: StatementRecord;
  ledger: StatementRecord;
  reason: string;
  confidence: 'certain' | 'sequence' | 'likely';
};
export type ReconciliationAmbiguity = {
  statement: StatementRecord;
  ledger?: StatementRecord;
  reason: string;
};
export type StatementReconciliation = {
  orientation: 'as_shown' | 'reversed';
  summary: {
    statement: number;
    ledger: number;
    matched: number;
    missing: number;
    ambiguous: number;
    ledgerOnly: number;
  };
  matched: ReconciliationPair[];
  missing: StatementRecord[];
  ambiguous: ReconciliationAmbiguity[];
  ledgerOnly: StatementRecord[];
};

const clean = (value?: string) =>
  String(value || '')
    .toLowerCase()
    .replace(/[\s·_\-—–()（）]/g, '');
const signature = (r: StatementRecord) => [r.kind, r.date, r.amount, clean(r.payee || r.title)].join('|');
function evidence(a: StatementRecord, b: StatementRecord) {
  const sameAmount = a.amount === b.amount,
    sameDate = !!a.date && a.date === b.date,
    sameKind = a.kind === b.kind;
  const sameFlow = !!a.externalId && a.externalId === b.externalId;
  const sameOrder = !!a.orderId && a.orderId === b.orderId;
  const incompatible =
    (a.externalId && b.externalId && !sameFlow) ||
    (a.orderId && b.orderId && !sameOrder) ||
    (a.platform && b.platform && clean(a.platform) !== clean(b.platform));
  if (sameFlow || sameOrder) {
    if (incompatible) return { score: 18, reason: '交易编号或平台冲突', strength: 'conflict' as const };
    if (!sameAmount || !sameKind || !a.amount)
      return { score: 18, reason: '编号一致，但金额或类型不同或缺失', strength: 'conflict' as const };
    return {
      score: sameFlow ? 22 : 20,
      reason: sameFlow ? '交易流水号一致' : '订单号一致',
      strength: 'id' as const,
    };
  }
  if (!sameKind || !sameAmount || !sameDate || !a.amount)
    return { score: -8, reason: '', strength: 'none' as const };
  if (incompatible) return { score: 4, reason: '交易编号或平台冲突', strength: 'conflict' as const };
  const t = normalizeTransactionTime(a.occurredAt),
    u = normalizeTransactionTime(b.occurredAt);
  if (t && u && !t.startsWith(u) && !u.startsWith(t))
    return { score: 4, reason: '交易时间不同', strength: 'conflict' as const };
  const merchant = clean(a.payee || a.title);
  if (merchant && merchant === clean(b.payee || b.title)) {
    if (t.length === 8 && t === u)
      return { score: 16, reason: '日期、金额、商家和时间一致', strength: 'time' as const };
    return { score: 9, reason: '日期、金额和商家一致', strength: 'signature' as const };
  }
  return { score: 4, reason: '日期和金额一致，但缺少唯一证据', strength: 'weak' as const };
}
function align(statement: StatementRecord[], ledger: StatementRecord[]) {
  const gap = -3,
    n = statement.length,
    m = ledger.length,
    trace = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  // Backtracking only needs the directions. Keep the previous scores in one row.
  const score = Int32Array.from({ length: m + 1 }, (_, j) => j * gap);
  trace[0].fill(2);
  for (let i = 1; i <= n; i++) {
    let previous = score[0];
    score[0] = i * gap;
    trace[i][0] = 1;
    for (let j = 1; j <= m; j++) {
      const diagonal = previous + evidence(statement[i - 1], ledger[j - 1]).score,
        up = score[j] + gap,
        left = score[j - 1] + gap;
      previous = score[j];
      score[j] = Math.max(diagonal, up, left);
      trace[i][j] = score[j] === diagonal ? 3 : score[j] === up ? 1 : 2;
    }
  }
  const pairs: { si: number; li: number }[] = [];
  let i = n,
    j = m;
  while (i || j) {
    const move = trace[i][j];
    if (move === 3) {
      const e = evidence(statement[i - 1], ledger[j - 1]);
      if (e.score >= 4) pairs.push({ si: i - 1, li: j - 1 });

      i--;
      j--;
    } else if (move === 1) {
      i--;
    } else {
      j--;
    }
  }
  return {
    score: score[m],
    pairs: pairs.reverse(),
  };
}
export function reconcileStatement(
  statement: StatementRecord[],
  ledgerInput: StatementRecord[],
): StatementReconciliation {
  if (!statement.length)
    return {
      orientation: 'as_shown',
      summary: {
        statement: 0,
        ledger: ledgerInput.length,
        matched: 0,
        missing: 0,
        ambiguous: 0,
        ledgerOnly: ledgerInput.length,
      },
      matched: [],
      missing: [],
      ambiguous: [],
      ledgerOnly: ledgerInput,
    };
  const dates = statement
    .map(r => r.date)
    .filter(Boolean)
    .sort();
  const flowIds = new Set(statement.map(r => r.externalId).filter(Boolean));
  const orderIds = new Set(statement.map(r => r.orderId).filter(Boolean));
  const ledger = ledgerInput.filter(
    r =>
      !dates.length ||
      (r.date >= dates[0] && r.date <= dates.at(-1)!) ||
      flowIds.has(r.externalId) ||
      orderIds.has(r.orderId),
  );

  // Bind identifiers independently of screenshot order. Repeated IDs require review.
  function index(rows: StatementRecord[], key: 'externalId' | 'orderId') {
    const map = new Map<string, StatementRecord[]>();
    for (const row of rows) {
      const value = row[key];
      if (!value) continue;
      const group = map.get(value);
      if (group) group.push(row);
      else map.set(value, [row]);
    }
    return map;
  }
  const paired = new Map<StatementRecord, StatementRecord>();
  const used = new Set<StatementRecord>();
  const uncertain = new Set<StatementRecord>();
  for (const key of ['externalId', 'orderId'] as const) {
    const left = index(statement, key),
      right = index(ledger, key);
    for (const [value, rows] of left) {
      const candidates = right.get(value);
      if (!candidates) continue;
      for (const row of rows) {
        if (paired.has(row)) continue;
        const candidate = candidates.find(r => !used.has(r));
        if (rows.length !== 1 || candidates.length !== 1 || !candidate) uncertain.add(row);
        if (candidate) {
          paired.set(row, candidate);
          used.add(candidate);
        }
      }
    }
  }

  const keyOf = (r: StatementRecord) => [r.kind, r.date, r.amount].join('|');
  const remaining = statement.filter(r => !paired.has(r) && !uncertain.has(r));
  const keys = new Set(remaining.map(keyOf));
  const candidates = ledger.filter(r => !used.has(r) && keys.has(keyOf(r)));
  const positions = new Map(ledger.map((r, i) => [r, i]));
  const anchors = statement.flatMap(r => (paired.has(r) ? [positions.get(paired.get(r)!)!] : []));
  const forward = align(remaining, candidates);
  const reversed = [...candidates].reverse();
  const reverse = align(remaining, reversed);
  const descending =
    reverse.score > forward.score ||
    (reverse.score === forward.score && anchors.length > 1 && anchors[0] > anchors.at(-1)!);
  const orderedLedger = descending ? reversed : candidates;
  for (const { si, li } of (descending ? reverse : forward).pairs) {
    paired.set(remaining[si], orderedLedger[li]);
    used.add(orderedLedger[li]);
  }
  const statementCounts = new Map<string, number>(),
    ledgerCounts = new Map<string, number>();
  for (const r of statement) statementCounts.set(signature(r), (statementCounts.get(signature(r)) || 0) + 1);
  for (const r of ledger) ledgerCounts.set(signature(r), (ledgerCounts.get(signature(r)) || 0) + 1);
  const matched: ReconciliationPair[] = [],
    ambiguous: ReconciliationAmbiguity[] = [],
    missing: StatementRecord[] = [];
  const duplicate = (a: StatementRecord, b: StatementRecord) =>
    (statementCounts.get(signature(a)) || 0) > 1 || (ledgerCounts.get(signature(b)) || 0) > 1;
  function anchor(row: StatementRecord, current: StatementRecord, before: boolean) {
    const other = paired.get(row);
    if (!other || uncertain.has(row)) return false;
    const earlier = positions.get(other)! < positions.get(current)!;
    if (earlier !== (descending ? !before : before)) return false;
    const strength = evidence(row, other).strength;
    return strength === 'id' || (strength === 'time' && !duplicate(row, other));
  }
  for (const [i, a] of statement.entries()) {
    const b = paired.get(a);
    if (uncertain.has(a)) {
      ambiguous.push({ statement: a, ledger: b, reason: '编号重复或已关联其他交易' });
      continue;
    }
    if (!b) {
      missing.push(a);
      continue;
    }
    const ev = evidence(a, b);
    if (ev.strength === 'conflict' || ev.strength === 'weak') {
      ambiguous.push({ statement: a, ledger: b, reason: ev.reason });
    } else if (ev.strength === 'id' || (ev.strength === 'time' && !duplicate(a, b))) {
      matched.push({ statement: a, ledger: b, reason: ev.reason, confidence: 'certain' });
    } else if (!duplicate(a, b)) {
      matched.push({ statement: a, ledger: b, reason: ev.reason, confidence: 'likely' });
    } else if (
      statement.slice(Math.max(0, i - 2), i).some(r => anchor(r, b, true)) &&
      statement.slice(i + 1, i + 3).some(r => anchor(r, b, false))
    ) {
      matched.push({
        statement: a,
        ledger: b,
        reason: '前后交易顺序吻合；' + ev.reason,
        confidence: 'sequence',
      });
    } else {
      ambiguous.push({ statement: a, ledger: b, reason: '存在同日同额同商家记录，但前后缺少足够锚点' });
    }
  }
  const result = {
    orientation: descending ? ('reversed' as const) : ('as_shown' as const),
    matched,
    missing,
    ambiguous,
    ledgerOnly: (descending ? [...ledger].reverse() : ledger).filter(r => !used.has(r)),
  };
  return {
    ...result,
    summary: {
      statement: statement.length,
      ledger: ledger.length,
      matched: matched.length,
      missing: missing.length,
      ambiguous: ambiguous.length,
      ledgerOnly: result.ledgerOnly.length,
    },
  };
}
