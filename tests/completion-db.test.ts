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
      const compact = await api('GET', url + scope + '&compact=1');
      assert.equal(compact.groups, undefined);
      assert.deepEqual(compact.totals, result.totals);
      assert.deepEqual(compact.rows, result.rows);
      assert.deepEqual(compact.daily, result.daily);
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

test(
  'activity split versions, amount consistency, personal recommendations and revocation',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { user, other, api, db, book, wallet } = await fixture();
    const familyId = (await api('POST', 'families', { name: 'Team' })).id;
    await db.query('insert into family_members(family_id,user_id) values($1,$2)', [familyId, other.id]);
    const activityId = (
      await api('POST', 'activities', {
        name: 'Tour',
        familyId,
        startsOn: '2026-02-12',
        endsOn: '2026-02-18',
      })
    ).id;
    const url = 'activities/' + activityId;
    const entries = ['13', '17', '27'].map(day => ({
      id: randomUUID(),
      kind: 'expense',
      amount: 400,
      category: '餐饮',
      payee: 'City Hotel',
      accountId: wallet,
      date: '2026-02-' + day,
    }));
    await api('POST', 'books/' + book + '/transactions', { entries });
    await api('PUT', 'activities/assign', { bookId: book, activityId, transactionId: entries[0].id });
    const report = await api('GET', url);
    assert.equal(report.payers[0].amount, 400);
    assert.equal(report.payers[0].name, user.name);
    const rule = await api('PUT', url + '/plan', { version: 0, rule: 'Hotel' });
    const suggestions = await api('GET', url + '/suggestions?book=' + book);
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].id, entries[1].id);
    assert.equal(suggestions[0].rule, true);
    assert.equal(suggestions[0].similar, true);
    assert.deepEqual(await api('GET', url + '/suggestions?book=' + book, undefined, 200, other), []);
    const people = [
      { name: 'A', paid: 300, weight: 1 },
      { name: 'B', paid: 100, weight: 1 },
      { name: 'C', paid: 0, weight: 2 },
    ];
    const split = { people, total: 400, mode: 'weight', settled: ['2-0'] };
    await api('PUT', url + '/plan', { version: rule.version, split: { ...split, settled: ['0-2'] } }, 400);
    await api('PUT', url + '/plan', { version: rule.version, split: { ...split, total: 399 } }, 409);
    const saved = await api('PUT', url + '/plan', { version: rule.version, split });
    assert.deepEqual(saved.split, split);
    assert.equal(saved.rule, 'Hotel');
    assert.equal((await api('GET', url + '/plan', undefined, 200, other)).split, null);
    await api('PUT', url + '/plan', { version: rule.version, split }, 409);
    await db.query('DELETE FROM family_members WHERE family_id=$1 AND user_id=$2', [familyId, other.id]);
    await api('GET', url + '/plan', undefined, 404, other);
  },
);

test(
  'family overview excludes pending and confirmed settlements from actionable balances',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, user, other, db, book, wallet } = await fixture();
    const id = (await api('POST', 'families', { name: 'Home' })).id;
    await db.query('insert into family_members(family_id,user_id) values($1,$2)', [id, other.id]);
    await db.query("UPDATE books SET kind='shared',family_id=$1 WHERE id=$2", [id, book]);
    await db.query("insert into members values($1,$2,'editor')", [book, other.id]);
    const partnerWallet = (await api('POST', 'assets', { name: 'Cash', type: 'cash' }, 200, other)).id;
    const transactionId = randomUUID();
    await api('POST', 'books/' + book + '/transactions', {
      entries: [
        {
          id: transactionId,
          accountId: wallet,
          payee: 'Shop',
          category: '餐饮',
          date: '2026-01-12',
          amount: 1200,
          kind: 'expense',
        },
      ],
    });
    const url = 'family-finance/' + id;
    const overview = 'family-finance/overview?familyId=' + id + '&from=2026-01-01&to=2026-01-31';
    await api('POST', url, {
      operation: 'shares',
      transactionId,
      shares: [
        { userId: user.id, amount: 800 },
        { userId: other.id, amount: 400 },
      ],
    });
    assert.deepEqual((await api('GET', overview)).due, [
      { debtor: other.id, creditor: user.id, remaining: 400, pending: 0 },
    ]);
    const movement = randomUUID();
    await api(
      'POST',
      url,
      {
        operation: 'create',
        id: movement,
        sourceId: partnerWallet,
        kind: 'aa',
        recipientId: user.id,
        amount: 250,
        date: '2026-01-13',
        expenseId: transactionId,
      },
      200,
      other,
    );
    const pending = (await api('GET', overview)).due[0];
    assert.equal(pending.pending, 250);
    assert.equal(pending.remaining, 150);
    assert.equal((await api('GET', url)).expenses[0].shares[1].pending, 250);
    await api('POST', url, { operation: 'confirm', id: movement, targetId: wallet });
    assert.equal((await api('GET', overview)).due[0].pending, 0);
    assert.equal((await api('GET', overview)).due[0].remaining, 150);
    await db.query('delete from members where book_id=$1 and user_id=$2', [book, other.id]);
    assert.deepEqual((await api('GET', overview, undefined, 200, other)).due, []);
  },
);

test(
  'owner-scoped ZIP, thumbnail access, retention boundaries and role audit',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, user, db, book, other, wallet } = await fixture();
    const { unzipSync, strFromU8 } = await import('fflate');
    const { mkdtemp, rm, copyFile, readFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { expireUserHistory } = await import('../src/server/data-center');
    const { downloadExport } = await import('../src/server/portable-export');
    const { receiptRoute } = await import('../src/server/receipts');
    const root = await mkdtemp(join(tmpdir(), 'tb-data-'));
    const original = process.env.RECEIPT_DIR;
    process.env.RECEIPT_DIR = root;
    try {
      await db.query("UPDATE books SET kind='shared' WHERE id=$1", [book]);
      await api('POST', 'books/' + book + '/members', { username: other.username, role: 'viewer' });
      const file = randomUUID(),
        expense = randomUUID();
      await copyFile('tests/fixtures/order-long.png', join(root, file));
      await db.query(
        "INSERT INTO receipt_files(id,book_id,user_id,name,mime,temporary) VALUES($1,$2,$3,'bill.png','image/png',true)",
        [file, book, user.id],
      );
      await api('POST', 'books/' + book + '/transactions', {
        entries: [
          {
            id: expense,
            kind: 'expense',
            amount: 300,
            date: '2026-01-02',
            category: '餐饮',
            payee: 'Vendor',
            accountId: wallet,
            attachmentIds: [file],
            retainReceipts: true,
          },
        ],
      });
      const before = await api('GET', 'data');
      assert.equal(before.prefs.temporaryDays, 7);
      assert.ok(before.events.some((x: { operation: string }) => x.operation === 'access.viewer'));
      assert.ok(before.events.some((x: { operation: string }) => x.operation === 'entry.new'));
      assert.ok(!('backups' in before));
      await api('PUT', 'data', { ...before.prefs, materialDays: 7 }, 400);
      await api('PUT', 'data', { ...before.prefs, confirmed: true, materialDays: 7, conversationDays: 30 });
      for (const u of [user, other]) {
        const conversation = randomUUID();
        await db.query(
          "INSERT INTO finance_conversations(id,book_id,user_id,title,updated_at) VALUES($1,$2,$3,'Sensitive text',now()-interval '42 days')",
          [conversation, book, u.id],
        );
        await db.query(
          "INSERT INTO ai_jobs(id,book_id,user_id,kind,status,payload,finished_at) VALUES($1,$2,$3,'assistant','complete','{}',now()-interval '8 days')",
          [randomUUID(), book, u.id],
        );
      }
      const counts = await expireUserHistory();
      assert.equal(counts.chats, 1);
      assert.equal(counts.materials, 1);
      assert.equal((await api('GET', 'data', undefined, 200, other)).counts.chats, 1);
      const thumbnail = () =>
        receiptRoute(
          new Request('http://localhost/api/receipts/' + file + '?preview=1'),
          ['receipts', file],
          other,
        );
      const response = await thumbnail();
      assert.equal(response.headers.get('content-type'), 'image/webp');
      const meta = await (
        await import('sharp')
      )
        .default(Buffer.from(await response.arrayBuffer()))
        .metadata();
      assert.ok(meta.width <= 400 && meta.height <= 520);
      const ticket = await api('POST', 'data/export', { files: true });
      await assert.rejects(downloadExport(other, ticket.id));
      const zip = await downloadExport(user, ticket.id);
      const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
      assert.equal(JSON.parse(strFromU8(files['transactions.json']))[0].id, expense);
      assert.deepEqual(Buffer.from(files['receipts/' + file + '.png']), await readFile(join(root, file)));
      assert.equal(JSON.parse(strFromU8(files['wallets.json']))[0].balance, -300);
      assert.ok(
        !Object.keys(files).find(k => k.includes('user') || k.includes('env') || k.includes('secret')),
      );
      assert.equal((await api('GET', 'data')).exports[0].status, 'complete');
      await assert.rejects(downloadExport(user, ticket.id));
      await api('DELETE', 'books/' + book + '/members', { id: other.id });
      await assert.rejects(thumbnail());
      assert.equal((await api('GET', 'data', undefined, 200, other)).counts.entries, 0);
    } finally {
      if (original === undefined) delete process.env.RECEIPT_DIR;
      else process.env.RECEIPT_DIR = original;
      await rm(root, { recursive: true, force: true });
    }
  },
);

test(
  'image capacity leaves text work runnable, model usage and rule history stay personal',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, db, user, other, book, wallet } = await fixture();
    const { withActor, withConnection } = await import('../src/server/db');
    const { nextJob } = await import('../src/server/job-worker');
    const { metered } = await import('../src/server/model-usage');
    const { consumeChatResponse } = await import('../src/server/ai');
    const run = await db.connect();
    try {
      await run.query('BEGIN');
      await withConnection(run, async () => {
        for (const [i, payload] of [{ images: ['test'] }, { image: 'test' }, { text: 'meal' }].entries()) {
          await run.query(
            "INSERT INTO ai_jobs(id,user_id,kind,book_id,payload,created_at) VALUES($1,$2,'assistant',$3,$4,'2011-01-01'::timestamp+interval '1 second'*$5)",
            [randomUUID(), user.id, book, payload, i],
          );
        }
        assert.ok((await nextJob(1)).payload.images);
        assert.equal((await nextJob(1)).payload.text, 'meal');
        assert.equal((await nextJob(2)).payload.image, 'test');
      });
    } finally {
      await run.query('ROLLBACK');
      run.release();
    }
    const now = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
    const url = 'data/usage?from=' + now + '&to=' + now;
    await withActor(user.id, async () => {
      await metered('fixture-model', 'assistant', capture =>
        consumeChatResponse(
          new Response(
            'data: {"choices":[{"delta":{"content":"demo"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":16,"completion_tokens":4,"total_tokens":20,"cost":0.002,"currency":"CNY"}}\n\ndata: [DONE]\n\n',
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
          () => {},
          undefined,
          capture,
        ),
      );
      await assert.rejects(
        metered('fixture-model', 'assistant', async () => {
          throw Error('interrupted');
        }),
      );
    });
    const records = await api('GET', url);
    assert.equal(records.length, 2);
    assert.equal(records.find((x: { total: number }) => x.total === 20).cost, '0.002');
    assert.equal(records.find((x: { failures: number }) => x.failures === 1).total, null);
    assert.deepEqual(await api('GET', url, undefined, 200, other), []);
    const entry = {
      id: randomUUID(),
      kind: 'expense',
      amount: 600,
      date: '2026-04-01',
      accountId: wallet,
      payee: 'Corner shop',
      category: '餐饮',
      categorySuggestion: {
        category: '餐饮',
        originalCategory: '其他',
        confidence: 1,
        basis: 'rule',
        evidenceCount: 0,
      },
    };
    await api('POST', 'books/' + book + '/transactions', { entries: [entry] });
    const history = 'category-rules?view=history';
    assert.equal((await api('GET', history)).items[0].payee, entry.payee);
    assert.equal((await api('GET', history, undefined, 200, other)).items.length, 0);
  },
);

test(
  'receipt confirmation uses the completed job and honest per-field denominators',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { db, user, api, other, book, wallet } = await fixture();
    const job = randomUUID(),
      draft = {
        recognitionJobId: job,
        id: randomUUID(),
        accountId: wallet,
        date: '2026-10-09',
        amount: 900,
        kind: 'expense',
        category: '餐饮',
        payee: 'Cafe',
        lineItems: [],
        orderId: '',
      };
    await db.query(
      "insert into ai_jobs(id,user_id,kind,book_id,payload,status,result) values($1,$2,'assistant',$3,'{}','complete',$4)",
      [job, user.id, book, { entries: [draft] }],
    );
    await api('POST', 'books/' + book + '/transactions', {
      entries: [{ ...draft, amount: 800, orderId: 'XXX' }],
    });
    const statistics = await api('GET', 'data');
    assert.deepEqual(statistics.checks, [
      { field: 'amount', accepted: 0, sample: 1 },
      { field: 'category', accepted: 1, sample: 1 },
      { field: 'order', accepted: 0, sample: 1 },
    ]);
    assert.deepEqual((await api('GET', 'data', undefined, 200, other)).checks, []);
  },
);

test(
  'limited chat filters previous messages, makes scoped queries and rejects broader tools',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, user, other, book, wallet, db } = await fixture();
    const { executeFinanceTool } = await import('../src/server/finance-agent');
    const { mayReuseTurn } = await import('../src/lib/chat-context');
    const second = (await api('POST', 'books', { name: 'Excluded', kind: 'private' })).id;
    const current = 'books/' + book + '/chat';
    const id = (await api('POST', current, { operation: 'create' })).id;
    const old = randomUUID();
    const previous = {
      analysisBooks: [{ id: second }],
      actions: [{ id: randomUUID(), status: 'pending' }],
      images: ['/api/receipts/' + randomUUID()],
    };
    await db.query(
      "insert into finance_turns(id,conversation_id,question,answer,status,artifacts) values($1,$2,'Earlier search needle','Secret keyword','complete',$3)",
      [old, id, previous],
    );
    assert.equal(mayReuseTurn({ artifacts: previous }, [book], true), false);
    assert.equal(
      mayReuseTurn({ artifacts: { analysisBooks: [{ id: book }], restricted: true } }, [book], true),
      true,
    );
    assert.equal((await api('GET', current + '?search=KEYWORD')).matches[0].turn, old);
    assert.equal((await api('GET', current + '?search=needle')).matches[0].id, id);
    await db.query("INSERT INTO members VALUES($1,$2,'viewer')", [book, other.id]);
    assert.deepEqual((await api('GET', current + '?search=needle', undefined, 200, other)).matches, []);
    const requestId = randomUUID(),
      range = { from: '2026-05-01', to: '2026-05-31' };
    const send = {
      operation: 'send',
      id,
      requestId,
      month: '2026-05',
      text: 'Category comparison',
      analysisBooks: [book],
      background: true,
      useHistory: true,
    };
    await api('POST', current, { ...send, analysisBooks: [randomUUID()] }, 403);
    await api('POST', current, { ...send, focus: { filters: { ...range, bookIds: [second] } } }, 403);
    await api('POST', current, {
      ...send,
      focus: { filters: { ...range, bookIds: [book], categories: ['餐饮'], min: 500 } },
    });
    const { payload } = (await db.query('select payload from ai_jobs where id=$1', [requestId])).rows[0];
    assert.deepEqual(payload.analysisBooks, [book]);
    assert.deepEqual(payload.previousActions, []);
    assert.deepEqual(payload.previousImages, []);
    assert.equal(payload.restricted, true);
    assert.equal(payload.useHistory, false);
    assert.equal(payload.focus.filters.min, 500);
    await api('POST', 'jobs/' + requestId + '/cancel', {});
    for (const b of [book, second])
      await api('POST', 'books/' + b + '/transactions', {
        entries: [
          {
            id: randomUUID(),
            kind: 'expense',
            amount: b === book ? 111 : 999,
            category: '餐饮',
            payee: 'Cafe',
            date: range.from,
            accountId: wallet,
          },
        ],
      });
    const ctx = {
      book,
      analysisBooks: [book],
      restricted: true,
      user,
      images: [],
      signal: new AbortController().signal,
    };
    const use = (name: string, params: unknown) =>
      executeFinanceTool(name, params, ctx, { tools: [], charts: [], drafts: [] });
    const data = await use('find_transactions', range);
    assert.equal(data.totals.expense, 111);
    assert.equal(data.rows[0].wallet_balances, undefined);
    await assert.rejects(use('financial_summary', { ...range, bookIds: [second] }), /超出/);
    await assert.rejects(use('financial_summary', { ...range, scope: 'personal_wallet' }), /超出/);
    await assert.rejects(use('budget_and_subscriptions', { month: '2026-05', bookIds: [second] }), /超出/);
    for (const tool of [
      'account_cashflow',
      'read_system',
      'search_system',
      'execute_action',
      'search_memory',
      'prepare_entries',
      'activity_overview',
      'family_options',
    ])
      await assert.rejects(use(tool, {}), /只读/);
  },
);

test(
  'OpenUI uses verified totals, rejects a forged view and retains useful content after interruption',
  { skip: !process.env.COMPLETION_TEST_DATABASE_URL },
  async () => {
    const { api, user, other, book, wallet, db } = await fixture();
    const { executeFinanceTool, runFinanceAgent } = await import('../src/server/finance-agent');
    const ctx = {
      book,
      user,
      images: [],
      signal: new AbortController().signal,
      analysisBooks: [book],
      restricted: true,
    };
    const { id } = await api('POST', 'books/' + book + '/chat', { operation: 'create' });
    const transaction = {
      id: randomUUID(),
      amount: 1789,
      date: '2026-05-02',
      payee: 'Food',
      category: '餐饮',
      accountId: wallet,
      kind: 'expense',
    };
    await api('POST', 'books/' + book + '/transactions', { entries: [transaction] });
    const args = {
      dimension: 'category',
      from: '2026-05-01',
      to: '2026-05-31',
      title: 'Verified',
      type: 'bar',
      panels: ['filters', 'unknown()', 'summary', 'details', 'scenario', 'summary'],
    };
    const chart = await executeFinanceTool('draw_chart', args, ctx, { charts: [], tools: [], drafts: [] });
    assert.deepEqual(chart.panels, ['filters', 'summary', 'details', 'scenario']);
    assert.equal(chart.data[0].value, 17.89);
    const turn = randomUUID(),
      url = 'books/' + book + '/chat';
    await db.query(
      "INSERT INTO finance_turns(id,conversation_id,question,answer,artifacts,status) VALUES($1,$2,'Check','Answer',$3,'complete')",
      [turn, id, { charts: [chart], tools: [], drafts: [] }],
    );
    await db.query("INSERT INTO members VALUES($1,$2,'viewer')", [book, other.id]);
    const request = {
      operation: 'save_view',
      id: turn,
      kind: 'turn',
      chart: chart.id,
      view: { panels: ['table'], saving: 50 },
    };
    await api('POST', url, request, 404, other);
    await api('POST', url, { ...request, chart: randomUUID() }, 404);
    await api(
      'POST',
      url,
      { ...request, view: { ...request.view, data: [{ name: 'invalid', value: 9999 }] } },
      400,
    );
    await api('POST', url, request);
    const current = (await api('GET', url + '?id=' + id)).turns[0].artifacts;
    assert.equal(current.charts[0].data[0].value, 17.89);
    assert.equal(current.views[chart.id].saving, 50);
    const report = (await api('POST', url, { operation: 'save_report', turnId: turn, title: 'Plan' })).id;
    await api('POST', url, { ...request, id: report, kind: 'report', view: { panels: ['trend'] } });
    assert.deepEqual((await api('GET', url)).reports[0].artifacts.views[chart.id].panels, ['trend']);
    let calls = 0;
    const events: string[] = [];
    await assert.rejects(
      runFinanceAgent(
        {
          ...ctx,
          question: 'monthly categories',
          month: '2026-05',
          history: [],
          emit: event => events.push(event),
        },
        async (_messages, tools) => {
          assert.ok(!JSON.stringify(tools).includes('search_system'));
          if (calls++) throw new Error('Interrupted');
          return {
            model: 'local fixture',
            message: {
              role: 'assistant',
              content: 'Read the chart',
              tool_calls: [
                {
                  id: 'a',
                  type: 'function',
                  function: { name: 'draw_chart', arguments: JSON.stringify(args) },
                },
              ],
            },
          };
        },
      ),
      (error: any) => {
        assert.ok(events.includes('tool_result'));
        assert.equal(error.partial.artifacts.charts[0].data[0].value, 17.89);
        assert.equal(error.partial.text, 'Read the chart');
        return true;
      },
    );
  },
);
