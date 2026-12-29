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
