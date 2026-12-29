import assert from 'node:assert/strict';
import test from 'node:test';
import { searchPhrase } from '../src/lib/search-phrase';
test('conditions are precise to cents and use the previous calendar month', () => {
  assert.deepEqual(searchPhrase('上个月超过100元的餐饮', '2026-01-17', ['餐饮']), {
    entity: 'transaction',
    from: '2025-12-01',
    to: '2025-12-31',
    category: '餐饮',
    min: '100.01',
    q: '',
  });
  assert.deepEqual(searchPhrase('昨天不超过2.75元的退款', '2024-03-01', []), {
    entity: 'transaction',
    from: '2024-02-29',
    to: '2024-02-29',
    max: '2.75',
    kind: 'refund',
    q: '',
  });
  assert.deepEqual(searchPhrase('Last month over 25.40 Dining', '2024-03-01', ['Dining']), {
    entity: 'transaction',
    from: '2024-02-01',
    to: '2024-02-29',
    min: '25.41',
    category: 'Dining',
    q: '',
  });
  assert.equal(searchPhrase('order 20260913', '2026-01-03', []), null);
  assert.equal(searchPhrase('低于0元', '2026-01-03', []), null);
  assert.equal(searchPhrase('超过1.234元', '2026-01-03', []), null);
});
