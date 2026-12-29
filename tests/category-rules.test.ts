import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merchantRule, candidateRules } from '../src/lib/category-rules';
import { emptyScene } from '../src/lib/entry-scene';
const row = {
  id: 'a',
  kind: 'expense',
  payee: 'Coffee',
  category: 'Meals',
  source: 'correction' as const,
  scene: emptyScene(),
};
const active = new Set(['Meals', 'Takeout']);
test('rule suggestions require repeated consistent personal corrections', () => {
  assert.equal(candidateRules([row], [], active).length, 0);
  const history = [row, { ...row, id: 'b' }];
  assert.deepEqual(candidateRules(history, [], active), [
    { merchant: 'Coffee', count: 2, category: 'Meals' },
  ]);
  assert.deepEqual(candidateRules([...history, { ...row, id: 'c', category: 'Takeout' }], [], active), []);
});
test('merchant rules respect explicit edits, refund status, active categories and exact payee', () => {
  const rules = new Map([['Coffee', 'Takeout']]);
  assert.equal(merchantRule(row, rules, active)?.category, 'Takeout');
  assert.equal(merchantRule({ ...row, categorySource: 'explicit' }, rules, active), null);
  assert.equal(merchantRule({ ...row, kind: 'refund' }, rules, active), null);
  assert.equal(merchantRule({ ...row, payee: 'Coffee store' }, rules, active), null);
  assert.equal(merchantRule(row, rules, new Set()), null);
});
