import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { testDatabaseUrl } from './helpers/test-database.mjs';
import { migrate } from '../scripts/migrate.mjs';

// Opt in on a disposable local test database. Each size uses the same date
// distribution and preserves normal constraints, triggers and wallet access.
test(
  'ledger reports and reference lookups at 1k, 10k and 100k rows',
  { skip: !process.env.SCALE_TEST_DATABASE_URL },
  async t => {
    process.env.DATABASE_URL = testDatabaseUrl('SCALE_TEST_DATABASE_URL').toString();
    const { db, withConnection } = await import('../src/server/db');
    const { report } = await import('../src/server/reports');
    const { existingEntries } = await import('../src/server/recognize');
    const c = await db.connect();
    try {
      await migrate(c);
      await c.query('BEGIN');
      const user = randomUUID(),
        book = randomUUID(),
        account = randomUUID();
      await c.query(
        "INSERT INTO users(id,username,name,password) VALUES($1::uuid,$1::text,'Fixture','unused')",
        [user],
      );
      await c.query("INSERT INTO accounts(id,name,type,owner_id) VALUES($1,'Wallet','bank',$2)", [
        account,
        user,
      ]);
      await c.query("INSERT INTO books(id,name,kind,owner_id) VALUES($1,'Fixture','private',$2)", [
        book,
        user,
      ]);
      await c.query("INSERT INTO members VALUES($1,$2,'owner')", [book, user]);
      await withConnection(c, async () => {
        let start = 1;
        for (const count of [1000, 10000, 100000]) {
          await c.query(
            `INSERT INTO transactions(id,book_id,account_id,kind,amount,date,category,payee,external_id,created_by)
          SELECT gen_random_uuid(),$1,$2,'expense',1234,'2026-01-01'::date+(i-1)%365,'Meals','Shop '||(i%100),'REF-'||i,$3
          FROM generate_series($4::int,$5::int) i`,
            [book, account, user, start, count],
          );
          start = count + 1;
          await c.query('ANALYZE transactions');
          const times = [];
          for (let sample = 0; sample < 3; sample++) {
            const a = performance.now();
            const monthly = await report(
              book,
              new URLSearchParams({ from: '2026-01-01', to: '2026-01-31', limit: '10' }),
              user,
            );
            const b = performance.now();
            const candidates = await existingEntries(book, [
              { kind: 'expense', date: '2026-02-01', payee: 'Shop', externalId: 'REF-1' },
            ]);
            const d = performance.now();
            assert.equal(monthly.totals.count, Math.floor(count / 365) * 31 + Math.min(count % 365, 31));
            assert.equal(monthly.totals.expense, monthly.totals.count * 1234);
            assert.equal(monthly.rows.length, 10);
            assert.ok(candidates.some(r => r.externalId === 'REF-1'));
            assert.ok(candidates.every(r => r.date === '2026-02-01' || r.externalId === 'REF-1'));
            times.push({
              reportMs: Math.round(b - a),
              lookupMs: Math.round(d - b),
              candidates: candidates.length,
            });
          }
          t.diagnostic(JSON.stringify({ count, times }));
        }
      });
    } finally {
      await c.query('ROLLBACK');
      c.release();
      await db.end();
    }
  },
);
