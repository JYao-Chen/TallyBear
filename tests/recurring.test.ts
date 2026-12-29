import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recurringCandidates } from '../src/lib/recurring';
const payments = ['2028-01-31', '2028-02-29', '2028-03-31'].map((date, i) => ({
  date,
  id: date,
  payee: 'cloud',
  accountId: 'a',
  category: 'Tools',
  amount: i === 2 ? 1300 : 1000,
}));
test('repeated personal charges survive month end and highlight price increases', () => {
  const [r] = recurringCandidates(payments, '2028-04-01');
  assert.equal(r.next, '2028-04-30');
  assert.equal(r.increase, 300);
  assert.equal(r.history.length, 3);
});
test('irregular, old and mixed-wallet charges stay out of recommendations', () => {
  assert.deepEqual(recurringCandidates(payments, '2028-08-01'), []);
  for (const patch of [{ date: '2028-01-14' }, { amount: 500 }, { accountId: 'b' }, { category: 'food' }])
    assert.deepEqual(
      recurringCandidates([{ ...payments[0], ...patch }, ...payments.slice(1)], '2028-04-01'),
      [],
    );
});
