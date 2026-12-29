import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './helpers/completion';
import type { StatementBatch } from '../src/lib/statement-batch';

after(async () => {
  if (process.env.COMPLETION_TEST_DATABASE_URL) {
    const { db } = await import('../src/server/db');
    await db.end();
  }
});
test(
  'batch isolation, decisions, duplicate prevention and atomic reversal',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, user, other, book, wallet, db } = await fixture();
    const url = 'books/' + book + '/reconciliation',
      entries = 'books/' + book + '/transactions';
    const make = (amount: number) => ({
      id: randomUUID(),
      accountId: wallet,
      date: '2026-12-29',
      kind: 'expense',
      payee: 'Shop',
      category: '餐饮',
      amount,
      status: 'paid',
      externalId: randomUUID(),
    });
    const existing = make(330);
    await api('POST', entries, { entries: [existing] });
    const duplicate = { ...existing, id: randomUUID() },
      missing = make(877);
    const start = { operation: 'start', id: randomUUID(), source: 'CSV', lines: [duplicate, missing] };
    let batch: StatementBatch = await api('POST', url, start);
    assert.equal(batch.summary.pending, 2);
    assert.equal(batch.summary.duplicate, 1);
    assert.equal(batch.summary.missing, 1);
    assert.equal((await api('POST', url, start)).version, 1);
    await api('GET', url, undefined, 403, other);
    await db.query("INSERT INTO members VALUES($1,$2,'editor')", [book, other.id]);
    assert.deepEqual((await api('GET', url, undefined, 200, other)).items, []);
    await api('GET', url + '?id=' + batch.id, undefined, 404, other);
    const act = (data: object, status = 200) =>
      api('POST', url, { id: batch.id, version: batch.version, ...data }, status);
    await act({ operation: 'post' }, 400);
    batch = await act({ operation: 'batch', choice: 'certain', ids: [duplicate.id] });
    await act({ operation: 'post', version: 1 }, 409);
    batch = await act({ operation: 'batch', choice: 'new', ids: [missing.id] });
    assert.equal(batch.summary.create, 1);
    assert.equal(batch.summary.link, 1);
    batch = await act({ operation: 'post' });
    assert.equal(batch.state, 'posted');
    await act({ operation: 'post' }, 409);
    assert.equal((await api('GET', entries)).length, 2);
    batch = await act({ operation: 'reverse' });
    assert.equal(batch.state, 'reversed');
    assert.deepEqual(
      (await api('GET', entries)).map((r: { id: string }) => r.id),
      [existing.id],
    );
    const lines = [make(923), make(924)];
    batch = await api('POST', url, { ...start, id: randomUUID(), lines });
    batch = await act({ operation: 'batch', choice: 'new', ids: lines.map(i => i.id) });
    batch = await act({ operation: 'post' });
    await db.query('UPDATE transactions SET version=version+1 WHERE id=$1', [lines[1].id]);
    await act({ operation: 'reverse' }, 409);
    assert.equal((await api('GET', entries)).length, 3);
    assert.equal((await api('GET', url + '?id=' + batch.id)).state, 'posted');
    const later = make(777);
    batch = await api('POST', url, { ...start, id: randomUUID(), lines: [later] });
    batch = await act({ operation: 'decide', line: later.id, change: { action: 'create' } });
    await api('POST', entries, { entries: [{ ...later, id: randomUUID() }] });
    await act({ operation: 'post' }, 409);
    const [linked] = await api('GET', url + '?find=' + later.externalId);
    batch = await act({ operation: 'decide', line: later.id, change: { action: 'link', target: linked } });
    assert.equal(batch.items[0].linked?.id, linked.id);
    assert.equal(batch.summary.create, 0);
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM statement_batches WHERE user_id=$1', [user.id])).rows[0].n,
      3,
    );
  },
);

test(
  'private records, currency, invoice ownership and shared book boundaries',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, user, other, book, wallet, db } = await fixture();

    const base = 'books/' + book + '/',
      url = base + 'records',
      id = randomUUID(),
      file = randomUUID();
    const foreign = { currency: 'JPY', amount: '1000', rate: '0.05' };
    const item = {
      id,
      kind: 'expense',
      amount: 5000,
      date: '2026-12-01',
      category: '购物',
      accountId: wallet,
      payee: 'Store',
      foreign,
    };
    await api('POST', base + 'transactions', { entries: [{ ...item, amount: 4999 }] }, 400);
    assert.equal((await api('GET', base + 'transactions')).length, 0);
    await api('POST', base + 'transactions', {
      entries: [item, { ...item, id: randomUUID(), date: '2026-12-02' }],
    });
    assert.equal((await api('GET', base + 'similar?id=' + id + '&kind=payee')).length, 1);
    const v = await api('GET', url + '?id=' + id);
    assert.deepEqual(v.foreign, foreign);
    await db.query("INSERT INTO members VALUES($1,$2,'editor')", [book, other.id]);
    await db.query(
      "INSERT INTO receipt_files(id,user_id,book_id,name,mime,temporary) VALUES($1,$2,$3,'invoice','image/png',true)",
      [file, user.id, book],
    );
    const doc = {
      ...v,
      invoice: 'demo-invoice',
      warranty: '2028-01-01',
      reimbursement: 'submitted',
      asset: 'A',
      favorite: true,
      file,
    };
    await api('PUT', url, { ...doc, version: 0 }, 403, other);
    const saved = await api('PUT', url, doc);
    await api('PUT', url, doc, 409);
    assert.equal((await api('GET', url + '?filter=warranty'))[0].invoice, 'demo-invoice');
    assert.equal((await api('GET', url + '?filter=favorite')).length, 1);
    assert.deepEqual(await api('GET', url, undefined, 200, other), []);
    assert.equal((await api('GET', url + '?id=' + id, undefined, 200, other)).file, null);
    await api('PUT', url, { ...saved, file: null, reimbursement: 'received' });
    assert.equal(
      (await db.query('SELECT temporary FROM receipt_files WHERE id=$1', [file])).rows[0].temporary,
      true,
    );
  },
);

test(
  'budget rollover uses the complete period; private and family savings can only be changed by members',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { user, other, book, api, wallet, db } = await fixture();
    const url = 'books/' + book + '/period-budgets';
    const plan = {
      id: randomUUID(),
      version: 0,
      name: 'Payday',
      kind: 'payday',
      start: '2028-01-01',
      day: 31,
      end: null,
      amount: 10000,
      category: '餐饮',
      carry: true,
    };
    await api('PUT', url, plan);
    await api('POST', 'books/' + book + '/transactions', {
      entries: ['2028-02-02', '2028-02-29'].map(date => ({
        id: randomUUID(),
        kind: 'expense',
        amount: 1234,
        date,
        accountId: wallet,
        payee: 'Food',
        category: '餐饮',
      })),
    });
    const [row] = await api('GET', url + '?at=2028-03-03');
    assert.equal(row.periods[1].carry, 8766);
    assert.equal(row.periods[1].remaining, 17532);
    await api('PUT', url, { ...plan, version: 1, carry: false });
    await api('DELETE', url, { id: plan.id, version: 1 }, 409);
    assert.equal((await api('GET', url + '?at=2028-03-03'))[0].periods[0].carry, 0);
    const family = (await api('POST', 'families', { name: 'Savings' })).id;
    const goal = {
      op: 'save',
      title: 'trip',
      id: randomUUID(),
      target: 300000,
      due: '2030-01-31',
      version: 0,
      familyId: family,
    };
    await api('POST', 'saving-targets', goal);
    await api('POST', 'saving-targets', { ...goal, id: randomUUID() }, 403, other);
    const progress = { op: 'progress', id: goal.id, amount: 50000, version: 1 };
    await api('POST', 'saving-targets', progress);
    await api('POST', 'saving-targets', progress, 409);
    assert.deepEqual(await api('GET', 'saving-targets?family=' + family, undefined, 200, other), []);
    await db.query('INSERT INTO family_members(family_id,user_id) VALUES($1,$2)', [family, other.id]);
    await api('POST', 'saving-targets', { ...progress, version: 2 }, 200, other);
    const [shared] = await api('GET', 'saving-targets?family=' + family);
    assert.equal(shared.total, 100000);
    assert.equal(shared.mine, 50000);
    assert.equal(shared.members.length, 2);
    await api(
      'POST',
      'saving-targets',
      { op: 'archive', id: goal.id, version: 3, archived: true },
      403,
      other,
    );
    await db.query('DELETE FROM family_members WHERE family_id=$1 AND user_id=$2', [family, other.id]);
    await api('POST', 'saving-targets', { ...progress, version: 3 }, 404, other);
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM transactions WHERE created_by=$1', [user.id])).rows[0].n,
      2,
    );
  },
);
test(
  'credit cycle charges repay once and respect account ownership',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { user, other, book, api, wallet, db } = await fixture();
    const card = (await api('POST', 'assets', { name: 'Card', type: 'credit' })).id;
    const v = { accountId: card, statementDay: 15, paymentDay: 1, version: 0 };
    await api('PUT', 'assets/credit-cycles', v, 403, other);
    await api('PUT', 'assets/credit-cycles', v);
    const post = (kind: string, amount: number, date: string) => ({
      id: randomUUID(),
      kind,
      amount,
      date,
      category: '其他',
      accountId: kind === 'transfer' ? wallet : card,
      targetId: kind === 'transfer' ? card : null,
    });
    await api('POST', 'books/' + book + '/transactions', {
      entries: [
        post('expense', 10000, '2026-02-11'),
        post('expense', 6000, '2026-02-18'),
        post('transfer', 7000, '2026-02-21'),
      ],
    });
    const { cycleStatus } = await import('../src/server/planning');
    const [cycle] = await cycleStatus(user.id, undefined, '2026-02-22');
    assert.equal(cycle.billed, 3000);
    assert.equal(cycle.unbilled, 6000);
    assert.equal(cycle.due, '2026-03-01');
    assert.deepEqual(await cycleStatus(other.id, undefined, '2026-02-22'), []);
    assert.equal(
      (await db.query('SELECT count(*)::int n FROM credit_cycles WHERE account_id=$1', [card])).rows[0].n,
      1,
    );
  },
);

test(
  'profile aggregates include all pages and retain scope in bucket drill-down',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { book, wallet, api } = await fixture();
    const entries = [500, 1300, 700].map((amount, index) => ({
      id: randomUUID(),
      date: index ? '2026-12-07' : '2026-12-06',
      amount,
      kind: 'expense',
      category: '餐饮',
      accountId: wallet,
      occurredAt: index ? '10:25:22' : '',
      scene: { type: 'dining', diningMode: 'delivery' },
    }));
    await api('POST', 'books/' + book + '/transactions', { entries });
    const url = 'books/' + book + '/report?profile=spending&limit=1&from=2026-12-01&to=2026-12-31';
    for (const scope of ['&basis=cashflow', '&basis=period_expense', '&scope=personal_expense']) {
      const result = await api('GET', url + scope);
      assert.equal(result.rows.length, 1);
      assert.deepEqual(
        result.patterns.amounts.map((r: { amount: number }) => r.amount),
        [500, 700, 1300],
      );
      assert.equal(result.daily[1].count, 2);
      for (const item of result.patterns.buckets) {
        const d = await api('GET', url + scope + '&bucket=' + item.dimension + '&bucketName=' + item.name);
        assert.equal(d.totals.expense, item.amount);
        assert.equal(d.totals.count, item.count);
      }
    }
    const day = await api('GET', url + '&bucket=hour&bucketName=10');
    assert.equal(day.totals.expense, 2000);
  },
);

test(
  'catalog labels never change a receipt, another reader or a basket quantity',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, db, book, other, wallet } = await fixture();
    const url = 'books/' + book + '/products';
    const query = url + '?from=2026-01-01&to=2026-04-30';
    const entries = ['01', '02', '03'].map((m, n) => ({
      id: randomUUID(),
      accountId: wallet,
      payee: 'Brand #1',
      category: '餐饮',
      kind: 'expense',
      date: '2026-' + m + '-20',
      amount: 500 + 100 * n,
      lineItems: [
        { name: n ? 'Milk' : 'Milk 1L', quantity: 1, amount: 200 + 100 * n },
        { name: 'Tea 250ml*4', quantity: 2, amount: 300 },
      ],
    }));
    await api('POST', 'books/' + book + '/transactions', { entries });
    assert.equal((await api('GET', query)).rows.length, 3);
    assert.equal((await api('GET', query + '&view=index')).basket, null);
    const changes = [
      { kind: 'product', source: 'Milk', label: 'Milk 1L', pack: { size: 1, unit: 'L' } },
      { kind: 'merchant', source: 'Brand #1', label: 'Brand', pack: null },
    ];
    await api('PUT', url, { changes }, 403, other);
    await api('PUT', url, { changes: [{ ...changes[0], pack: { size: 0, unit: 'L' } }] }, 400);
    await api('PUT', url, { changes });
    const summary = await api('GET', query);
    assert.equal(summary.rows.length, 2);
    assert.equal(summary.rows.find((x: { name: string }) => x.name === 'Milk 1L').total, 900);
    const labels = await api('GET', query + '&view=labels');
    assert.equal(labels.rows.filter((x: { pack: unknown }) => x.pack).length, 1);
    const details = await api('GET', query + '&name=Milk%201L');
    assert.equal(details.rows.length, 3);
    assert.equal(details.rows[0].payee, 'Brand');
    assert.equal(details.rows[0].source, 'Milk');
    assert.equal((await api('GET', query + '&view=index')).basket.index, 140);
    await db.query("INSERT INTO members VALUES($1,$2,'editor')", [book, other.id]);
    assert.equal((await api('GET', query, undefined, 200, other)).rows.length, 3);
    await api('PUT', url, { changes: changes.map(x => ({ ...x, label: x.source, pack: null })) });
    assert.equal((await api('GET', query)).rows.length, 3);
    assert.equal(
      (await db.query('SELECT payee FROM transactions WHERE id=$1', [entries[1].id])).rows[0].payee,
      'Brand #1',
    );
  },
);
