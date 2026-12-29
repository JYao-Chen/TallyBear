import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileStatement, type StatementRecord } from '../src/lib/statement-reconciliation';

const row = (
  id: string,
  amount: number,
  payee: string,
  occurredAt: string,
  externalId = '',
): StatementRecord => ({ id, kind: 'expense', amount, date: '2026-09-20', payee, occurredAt, externalId });

test('相同商家和金额的多笔交易可由前后强锚点按顺序对齐', () => {
  const statement = [
    row('s1', 1000, '早餐', '08:00', 'flow-a'),
    row('s2', 500, '公交', '08:30'),
    row('s3', 500, '公交', '09:00'),
    row('s4', 3000, '午餐', '12:00', 'flow-d'),
  ];
  const ledger = [
    row('l1', 1000, '早餐', '08:00', 'flow-a'),
    row('l2', 500, '公交', ''),
    row('l3', 500, '公交', ''),
    row('l4', 3000, '午餐', '12:00', 'flow-d'),
  ];
  const result = reconcileStatement(statement, ledger);
  assert.equal(result.summary.matched, 4);
  assert.equal(result.matched.filter(m => m.confidence === 'sequence').length, 2);
  assert.equal(result.summary.ambiguous, 0);
});

test('没有相邻锚点时不把同日同额同商家的重复记录强行认作同一笔', () => {
  const statement = [row('s1', 500, '公交', ''), row('s2', 500, '公交', '')],
    ledger = [row('l1', 500, '公交', ''), row('l2', 500, '公交', '')];
  const result = reconcileStatement(statement, ledger);
  assert.equal(result.summary.matched, 0);
  assert.equal(result.summary.ambiguous, 2);
});

test('序列中缺少的账单项会单独标记为疑似漏记', () => {
  const statement = [
      row('s1', 1000, '早餐', '08:00', 'a'),
      row('s2', 2600, '药店', '10:00', 'missing'),
      row('s3', 3000, '午餐', '12:00', 'c'),
    ],
    ledger = [row('l1', 1000, '早餐', '08:00', 'a'), row('l3', 3000, '午餐', '12:00', 'c')];
  const result = reconcileStatement(statement, ledger);
  assert.deepEqual(
    result.missing.map(r => r.id),
    ['s2'],
  );
  assert.equal(result.summary.matched, 2);
});

test('相同流水号但金额不一致时提示核对，不会标记为已匹配', () => {
  const statement = [row('s1', 2600, '药店', '10:00', 'same-flow')],
    ledger = [row('l1', 2500, '药店', '10:00', 'same-flow')];
  const result = reconcileStatement(statement, ledger);
  assert.equal(result.summary.matched, 0);
  assert.equal(result.summary.ambiguous, 1);
  assert.match(result.ambiguous[0].reason, /金额或类型不同/);
});

test('同分钟不同流水、秒数或商家不得自动匹配', () => {
  const a = row('a', 2000, '茶店', '12:30:02', '111');
  for (const b of [
    row('b', 2000, '商场', '12:30:58', '222'),
    row('b', 2000, '茶店', '12:30:58'),
    row('b', 2000, '茶店', '12:30:02', '222'),
    row('b', 2000, '商场', '12:30:02'),
    { ...a, id: 'b', orderId: 'order-2' },
  ]) {
    const result = reconcileStatement([{ ...a, orderId: 'order-1' }], [b]);
    assert.equal(result.summary.matched, 0);
    assert.equal(result.summary.ambiguous, 1);
    assert.equal(result.summary.missing, 0);
  }
});

test('只有分钟时不推断秒级证据，精确时间加相同商家才是强证据', () => {
  const a = row('a', 2000, '茶店', '12:30:02');
  assert.equal(
    reconcileStatement([a], [{ ...a, id: 'b', occurredAt: '12:30' }]).matched[0].confidence,
    'likely',
  );
  assert.equal(reconcileStatement([a], [{ ...a, id: 'b' }]).matched[0].confidence, 'certain');
});

test('跨日仅按强编号找回候选，不扩大仅账本存在的日期范围', () => {
  const a = row('a', 2000, '茶店', '', '111');
  const b = { ...a, id: 'b', date: '2026-09-21' };
  const result = reconcileStatement([a], [b, { ...b, id: 'c', externalId: '222' }]);
  assert.equal(result.matched[0]?.ledger.id, 'b');
  assert.equal(result.summary.ledgerOnly, 0);
  assert.equal(result.summary.missing, 0);
  assert.equal(reconcileStatement([a], [{ ...b, amount: 1800 }]).summary.ambiguous, 1);
});

test('流水号相同但平台不同、编号重复时交给人工复核', () => {
  const a = { ...row('a', 500, '茶店', '', '111'), platform: '微信' };
  const b = { ...a, id: 'b' };
  assert.equal(reconcileStatement([a], [{ ...b, platform: '支付宝' }]).summary.ambiguous, 1);
  assert.equal(reconcileStatement([a], [b, { ...b, id: 'c' }]).summary.matched, 0);
});

test('乱序编号仍一一匹配，不产生重复补录草稿', () => {
  const entries = ['1', '2', '3', '4'].map(id => row(id, 500, '地铁', '', id));
  const r = reconcileStatement(entries, [entries[0], entries[2], entries[1], entries[3]]);
  assert.equal(r.summary.matched, 4);
  assert.ok(r.matched.every(m => m.statement.externalId === m.ledger.externalId));
});
