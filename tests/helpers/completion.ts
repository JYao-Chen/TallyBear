import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { migrate } from '../../scripts/migrate.mjs';
import { testDatabaseUrl } from './test-database.mjs';
import type { User } from '../../src/server/access';

export async function fixture() {
  process.env.DATABASE_URL = testDatabaseUrl('COMPLETION_TEST_DATABASE_URL').href;
  process.env.APP_ORIGIN = 'http://127.0.0.1:3016';
  process.env.APP_CURRENCY = 'CNY';
  const { db } = await import('../../src/server/db');
  const { dispatch } = await import('../../src/server/http/router');
  const c = await db.connect();
  try {
    await migrate(c);
  } finally {
    c.release();
  }
  await db.query("INSERT INTO deployment_settings VALUES(1,'CNY') ON CONFLICT DO NOTHING");
  const user: User = {
    id: randomUUID(),
    name: 'One',
    username: randomUUID(),
    admin: false,
    theme: 'bear',
    avatar: '',
  };
  const other: User = { ...user, id: randomUUID(), name: 'Two', username: randomUUID() };
  for (const u of [user, other])
    await db.query("INSERT INTO users(id,name,username,password) VALUES($1,$2,$3,'unused')", [
      u.id,
      u.name,
      u.username,
    ]);
  const api = async (method: string, path: string, body?: unknown, status = 200, actor = user) => {
    const origin = process.env.APP_ORIGIN!;
    const req = new NextRequest(origin + '/api/' + path, {
      method,
      headers: { origin },
      body: JSON.stringify(body),
    });
    const res = await dispatch(req, path.split('?')[0].split('/'), actor);
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data).slice(0, 240));
    return data;
  };
  const book = (await api('POST', 'books', { name: 'Fixtures', kind: 'private' })).id as string;
  const wallet = (await api('POST', 'assets', { name: 'Wallet', type: 'bank' })).id as string;
  return { db, user, other, api, book, wallet };
}
