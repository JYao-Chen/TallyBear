import test from 'node:test';
import assert from 'node:assert/strict';
import { convertForeign } from '../src/lib/entry-records';
test('convert manually supplied rate with one final cent rounding', () => {
  const money = (amount: string, rate: string) => convertForeign({ currency: 'JPY', amount, rate });
  assert.equal(money('10.005', '1'), 1001);
  assert.equal(money('10699', '0.053704'), 57458);
  assert.equal(money('12.123456', '1.2345678901'), 1497);
  for (const s of ['-10', '0', '0x1', 'e3', '9.9999999']) assert.equal(money(s, '1'), null);
  assert.equal(money('100', '0'), null);
});
