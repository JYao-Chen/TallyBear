import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discountShares, perUnit, priceSummary, purchases } from '../src/lib/product-prices';
import { productPack as packSize, comparableBasket } from '../src/lib/product-catalog';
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
  for (const name of ['牛奶 200ml×6', '牛奶 6×200ml', 'Milk 200mL x 6', '牛奶 200毫升6盒装'])
    assert.deepEqual(packSize(name), { size: 1.2, unit: 'L' });
  assert.deepEqual(packSize('卫生纸十层 10卷装'), { size: 10, unit: 'piece' });
  assert.deepEqual(packSize('苹果 3斤'), { size: 1.5, unit: 'kg' });
  for (const name of [
    '茶叶',
    '牛奶 200ml 6盒',
    '奶茶 250ml+50ml',
    '500g+赠品',
    '3x200ml×5',
    '200ml×0',
    '200ml*3*2',
    '500g至600g',
  ])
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

test('merged products preserve receipt labels and compare compatible sizes', () => {
  const rows = purchases([order], 'Milk', [
    { kind: 'product', source: 'A', label: 'Milk', pack: { size: 0.5, unit: 'L' } },
    { kind: 'product', source: 'B', label: 'Milk', pack: { size: 1, unit: 'L' } },
    { kind: 'merchant', source: 'store', label: 'Square', pack: null },
  ]);
  assert.deepEqual(
    rows.map(x => x.source),
    ['A', 'B'],
  );
  assert.equal(rows[0].merchant, 'store');
  assert.equal(rows[1].payee, 'Square');
  assert.equal(priceSummary(perUnit(rows, 'L'), 'price').average, 750);
  assert.equal(perUnit(rows, 'kg').length, 0);
});

test('basket keeps base quantities fixed, excludes sparse goods and mixed measures', () => {
  const rows = ['2026-02', '2026-03', '2026-04'].flatMap((month, i) => [
    { month, name: 'apple', unit: 'kg' as const, quantity: i + 1, amount: (i + 1) * (100 + i * 10) },
    { month, name: 'tea', unit: 'L' as const, quantity: 2, amount: 300 },
  ]);
  const basket = comparableBasket(rows);
  assert.equal(basket?.index, 105);
  assert.equal(basket?.base, 400);
  assert.equal(basket?.current, 420);
  assert.equal(comparableBasket(rows.slice(0, 4)), null);
  assert.equal(comparableBasket(rows.slice(1)), null);
  assert.equal(comparableBasket([...rows, { ...rows[0], unit: 'piece' }]), null);
});
