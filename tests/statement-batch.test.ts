import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseTable } from '../src/lib/bill-import';
import { batchLine, lowRisk, reviewStatement, summarizeBatch } from '../src/lib/statement-batch';

const accountId = randomUUID();
const make = (payee: string, externalId: string) =>
  batchLine.parse({
    id: randomUUID(),
    kind: 'expense',
    date: '2026-12-20',
    occurredAt: '08:23:06',
    amount: 1320,
    payee,
    category: '餐饮',
    accountId,
    externalId,
    status: 'paid',
  });
test('paste rows need explicit direction; ambiguous accounts are left for review', () => {
  const names = [{ id: accountId, name: '微信零钱' }];
  const text =
    '日期\t类型\t金额\t商家\t分类\t钱包\t流水号\n2026-12-20 08:23:06\t支出\t13.20\t早餐\t餐饮\t微信零钱\t111';
  const [row] = parseTable(text, names, randomUUID);
  assert.equal(row.amount, 1320);
  assert.equal(row.occurredAt, '08:23:06');
  assert.equal(parseTable(text, [...names, ...names], randomUUID)[0].accountId, '');
  assert.throws(() => parseTable(text.replace('支出', '未付款'), names, randomUUID));
  assert.throws(() => parseTable(text.replace('12-20', '13-99'), names, randomUUID));
});
test('a second channel referencing an existing charge never becomes an automatic new payment', () => {
  const a = make('Cafe', 'A'),
    b = make('Cafe', 'B');
  const [match, review] = reviewStatement([a, b], [{ ...a, id: randomUUID(), version: 1 }]);
  assert.equal(match.issue, 'duplicate');
  assert.equal(review.issue, 'conflict');
  assert.equal(lowRisk(review), false);
  const [first, second] = reviewStatement([a, b], []);
  assert.ok(lowRisk(first));
  assert.ok(!lowRisk(second));
  const totals = summarizeBatch([first, second]);
  assert.equal(totals.pending, 2);
  assert.equal(totals.expense, 0);
});
