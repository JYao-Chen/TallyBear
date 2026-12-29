import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quantile, sumBand, unusuallyHigh, daysBefore } from '../src/lib/spending-patterns';
test('amount bands weight repeated purchases and skip unsupported anomaly claims', () => {
  const rows = [
    { amount: 100, count: 4 },
    { amount: 450, count: 4 },
    { amount: 600, count: 1 },
  ];
  assert.equal(quantile(rows, 0.25), 100);
  assert.equal(quantile(rows, 0.9), 600);
  assert.equal(unusuallyHigh(rows), 976);
  assert.equal(unusuallyHigh(rows.slice(0, 1)), null);
  assert.deepEqual(
    sumBand(rows, n => n <= 450),
    { count: 8, amount: 2200 },
  );
  assert.equal(daysBefore('2028-03-01', 1), '2028-02-29');
});
