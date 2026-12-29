import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateAmount } from '../src/lib/amount-calculator';
test('keypad prioritizes products and rounds once in minor units', () => {
  for (const [e, cents] of [
    ['12.50+3×2−1.15', 1735],
    ['1÷3×3', 100],
    ['1÷8', 13],
    ['0.1+0.2', 30],
    ['10−9÷3+1', 800],
    ['2−3+2', 100],
  ] as const)
    assert.equal(calculateAmount(e), cents, e);
});
test('incomplete, unsafe or non-positive input cannot replace a draft', () => {
  for (const e of [
    '',
    '1.',
    '1÷0',
    '12−15',
    '0',
    '1+',
    '0.0001',
    'NaN',
    '1e6',
    '1.5.6',
    '1'.repeat(97),
    '1000000000.01',
  ])
    assert.equal(calculateAmount(e), null, e);
});

import { emptyScene, hasScene } from '../src/lib/entry-scene';
test('empty draft restored from jsonb is still eligible for quick entry', () => {
  const restored = Object.fromEntries(Object.entries(emptyScene()).reverse());
  assert.equal(hasScene(restored), false);
  assert.equal(hasScene({ ...restored, diningMode: 'unknown' }), false);
  assert.equal(hasScene({ ...restored, merchant: 'store' }), true);
});
