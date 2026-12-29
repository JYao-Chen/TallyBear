import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discountShares, packSize, priceSummary, purchases } from '../src/lib/product-prices';
import { lineItemsSchema } from '../src/lib/line-items';
const items = lineItemsSchema.parse([
  { name: 'A', quantity: 2, amount: 1000 },
  { name: 'B', quantity: 1, amount: 500 },
  { name: 'fee', kind: 'fee', amount: 30 },
  { name: 'coupon', kind: 'discount', amount: -101 },
]);
const order = {
  id: 'a',
  date: '2026-01-02',
  payee: 'store',
  platform: 'web',
  amount: 1429,
  line_items: items,
};
test('discount shares reconcile to cents and exclude fees and incomplete orders', () => {
  assert.deepEqual(discountShares(items, 1429), [67, 34, 0, 0]);
  assert.equal(discountShares(items, 1450), null);
  assert.equal(discountShares([{ ...items[0], amount: null }], 0), null);
  assert.deepEqual(purchases([order], 'fee'), []);
  const rows = purchases(
    [
      order,
      { ...order, date: '2026-01-01', amount: 200, line_items: [{ ...items[0], quantity: 1, amount: 200 }] },
    ],
    'A',
  );
  assert.equal(rows[0].allocated, 466.5);
  assert.deepEqual(priceSummary(rows, 'price'), { lowest: 200, average: 400, latest: 500 });
  assert.equal(priceSummary([{ ...rows[0], quantity: null }], 'price').average, null);
});
test('unit prices avoid treating bundles and ambiguous sizes as one pack', () => {
  assert.deepEqual(packSize('牛奶 250mL'), { size: 0.25, unit: 'L' });
  assert.deepEqual(packSize('大米 5公斤'), { size: 5, unit: 'kg' });
  for (const name of ['茶叶', '牛奶 200ml×6', '牛奶 200ml 6盒', '奶茶 250ml+50ml'])
    assert.equal(packSize(name), null);
});
import { purchaseRhythm } from '../src/lib/product-prices';
test('purchase intervals deduplicate shopping days and exclude the latest day from the price baseline', () => {
  const rows = [1, 3, 7, 7].map(day => ({
    ...purchases([order], 'A')[0],
    date: '2026-01-0' + day,
    price: day === 7 ? 600 : 500,
  }));
  assert.deepEqual(purchaseRhythm(rows, 'price'), {
    typicalDays: 3,
    next: '2026-01-10',
    aboveAverage: { current: 600, before: 500, percent: 20 },
  });
  assert.equal(purchaseRhythm(rows.slice(2), 'price'), null);
  assert.equal(purchaseRhythm(rows, 'allocated')?.aboveAverage, null);
});
