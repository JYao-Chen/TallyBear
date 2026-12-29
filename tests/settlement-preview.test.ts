import test from 'node:test';
import assert from 'node:assert/strict';
import { splitExpense } from '../src/lib/settlement-preview';
test('weighted settlement distributes all cents and offsets multiple payers', () => {
  for (const total of [1, 100, 5099, 9999999]) {
    for (const weights of [
      [1, 1, 1],
      [1, 3, 6],
      [8, 0, 3],
    ]) {
      const paid = [Math.floor(total / 3), 0, total - Math.floor(total / 3)];
      const result = splitExpense(
        total,
        weights.map((weight, i) => ({ weight, paid: paid[i] })),
      )!;
      for (const transfer of result.transfers) {
        paid[transfer.from] += transfer.amount;
        paid[transfer.to] -= transfer.amount;
      }
      assert.deepEqual(paid, result.shares);
      assert.equal(
        paid.reduce((a, b) => a + b, 0),
        total,
      );
    }
  }
  assert.equal(
    splitExpense(5, [
      { weight: 1, paid: 2 },
      { weight: 1, paid: 1 },
    ]),
    null,
  );
  assert.equal(
    splitExpense(3, [
      { weight: 0, paid: 2 },
      { weight: 0, paid: 1 },
    ]),
    null,
  );
});
