import test from 'node:test';
import assert from 'node:assert/strict';
import {
  comparisonRanges,
  cumulative,
  categoryChanges,
  budgetPace,
  shiftMonth,
} from '../src/lib/period-insights';
test('monthly comparison clips shorter months and includes today once', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(comparisonRanges('2028-03', '2028-03-31').previous.to, '2028-02-29');
  assert.equal(comparisonRanges('2028-02', '2028-02-11').previous.to, '2028-01-11');
  assert.equal(comparisonRanges('2028-01', '2028-02-11').previous.to, '2027-12-31');
  assert.deepEqual(budgetPace('2028-02', '2028-02-28', 2001), { days: 2, daily: 1000 });
  assert.equal(budgetPace('2028-01', '2028-02-01', 20), null);
});
test('cumulative and changes retain refunds, zero days and disappeared categories', () => {
  const series = cumulative(
    [
      { date: '2028-03-02', expense: 500, income: 0 },
      { date: '2028-03-04', expense: -650, income: 0 },
      { date: '2028-03-05', expense: 1000, income: 0 },
    ],
    comparisonRanges('2028-03', '2028-03-04').current,
  );
  assert.deepEqual(series, [0, 0, 500, 500, -150]);
  assert.deepEqual(
    categoryChanges(
      [
        { name: 'A', value: 50 },
        { name: 'B', value: 200 },
      ],
      [
        { name: 'A', value: 100 },
        { name: 'C', value: 300 },
      ],
    ).map(c => c.change),
    [-300, 200, -50],
  );
});

import { priorRange, expenseDrivers } from '../src/lib/period-insights';
test('whole calendar periods and custom periods compare to their exact predecessor', () => {
  assert.deepEqual(priorRange({ from: '2028-01-01', to: '2028-03-31' }), {
    from: '2027-10-01',
    to: '2027-12-31',
  });
  assert.deepEqual(priorRange({ from: '2028-03-01', to: '2028-03-07' }), {
    from: '2028-02-23',
    to: '2028-02-29',
  });
  assert.deepEqual(priorRange({ from: '2028-02-01', to: '2028-02-29' }, true), {
    from: '2027-02-01',
    to: '2027-02-28',
  });
});
test('frequency, average amount and refunds reconcile to the exact change', () => {
  assert.deepEqual(
    expenseDrivers({ purchases: 5, gross: 760, expense: 720 }, { purchases: 3, gross: 301, expense: 300 }),
    { change: 420, volume: 201, average: 258, refunds: -39 },
  );
  assert.equal(
    expenseDrivers({ purchases: 2, gross: 150, expense: 140 }, { purchases: 0, gross: 0, expense: 0 })
      .average,
    0,
  );
});
