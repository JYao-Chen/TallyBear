import test from 'node:test';
import assert from 'node:assert/strict';
import {
  budgetRanges,
  periodTotals,
  statementDates,
  creditAmounts,
  type PeriodPlan,
} from '../src/lib/planning';
const plan: PeriodPlan = {
  id: 'x',
  version: 0,
  name: 'test',
  kind: 'payday',
  start: '2028-01-01',
  end: null,
  day: 31,
  amount: 10000,
  category: '',
  carry: true,
};
test('payday periods keep a month-end anchor through leap February, never overlap, and carry only unused money', () => {
  const ranges = budgetRanges(plan, '2028-04-02');
  assert.deepEqual(ranges, [
    { from: '2028-01-31', to: '2028-02-28' },
    { from: '2028-02-29', to: '2028-03-30' },
    { from: '2028-03-31', to: '2028-04-29' },
  ]);
  const rows = periodTotals(plan, ranges, [
    { date: '2028-02-28', expense: 8001, income: 0 },
    { date: '2028-02-29', expense: 12000, income: 200 },
    { date: '2028-04-01', expense: -20, income: 0 },
  ]);
  assert.deepEqual(
    rows.map(x => x.remaining),
    [1999, -1, 10020],
  );
  assert.deepEqual(
    rows.map(x => x.carry),
    [0, 1999, 0],
  );
  assert.equal(budgetRanges({ ...plan, carry: false }, '2028-04-02').length, 1);
  assert.deepEqual(budgetRanges({ ...plan, kind: 'year', carry: false }, '2029-01-01'), [
    { from: '2029-01-01', to: '2029-12-31' },
  ]);
  assert.deepEqual(budgetRanges({ ...plan, kind: 'custom', end: '2028-04-03', carry: false }, '2028-01-01'), [
    { from: plan.start, to: '2028-04-03' },
  ]);
});
test('statement and payment dates wrap years and cap days; existing installments are never double counted', () => {
  const c = { statementDay: 31, paymentDay: 7 };
  assert.deepEqual(statementDates('2028-01-02', c), {
    from: '2027-12-01',
    statement: '2027-12-31',
    due: '2028-01-07',
    next: '2028-01-31',
    nextDue: '2028-02-07',
  });
  assert.equal(statementDates('2028-02-29', c).statement, '2028-02-29');
  assert.deepEqual(creditAmounts(-9000, -9700, 500, 2500, 1500), {
    outstanding: 9700,
    planned: 2500,
    billed: 7000,
    unbilled: 200,
  });
  assert.equal(creditAmounts(-100, 1000, 1400, 0, 0).billed, 0);
});
import { budgetProjection } from '../src/lib/planning';
test('future budget estimate keeps posted expenses separate from variable and future planned payments', () => {
  const result = budgetProjection('2028-02-10', 5000, 2000, [
    { name: 'fixed', amount: 999, date: '2028-02-19' },
  ]);
  assert.equal(result.variable, 3800);
  assert.equal(result.expected, 9799);
  assert.equal(budgetProjection('2028-02-29', 2345, 2000, []).expected, 2345);
});
