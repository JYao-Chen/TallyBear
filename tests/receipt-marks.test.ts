import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { locateReceiptFields, mergedMarks, receiptMarks } from '../src/lib/receipt-marks';
import { verifyItemTotal, normalizeRecognizedLineItems, lineItemsSchema } from '../src/lib/line-items';

test('receipt crops map back to the authorized image and discard uncertain field locations', () => {
  const entry = { amount: 400, orderId: 'A4', lineItems: [{ name: 'Tea' }] },
    file = randomUUID();
  const marks = locateReceiptFields(
    [
      { field: 'amount', box: [50, 90, 300, 120], file: 'not-picked' },
      { field: 'item', index: 0, box: [0, 0, 1000, 1000] },
      { field: 'order', box: [2, 3, 1, 5] },
      { field: 'item', index: 55, box: [0, 1, 2, 3] },
      { field: 'amount', box: [0, 0, 1, 1001] },
    ],
    entry,
    { top: 2000, height: 2000, originalHeight: 5000 },
    file,
  );
  assert.equal(marks.length, 2);
  assert.equal(marks[0].file, file);
  assert.deepEqual(marks[0].box, [50, 436, 300, 448]);
  assert.deepEqual(marks[1].box, [0, 400, 1000, 800]);
  assert.equal(receiptMarks.parse(marks)[1].label, 'Tea');
  assert.deepEqual(mergedMarks({ ...entry, amount: 300 }, [{ ...entry, marks }]).marks, [marks[1]]);
});

test('manual receipt keys reconcile discounts, free goods, and two genuine same-price rows', () => {
  const cases = JSON.parse(readFileSync('tests/fixtures/receipt-truth.json', 'utf8'));
  for (const receipt of cases) {
    const items = lineItemsSchema.parse(
      normalizeRecognizedLineItems(
        receipt.items.map(([name, amount]: [string, number]) => ({
          name,
          amount,
          kind: amount < 0 ? 'discount' : 'item',
        })),
      ),
    );
    assert.equal(items.length, receipt.items.length);
    if (items.length) assert.equal(verifyItemTotal(items, receipt.amount).status, 'verified');
  }
  assert.equal(cases[2].items.filter(([name]: [string]) => name === 'Tea').length, 2);
});
