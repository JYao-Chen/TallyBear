// Use a separate local server running a disposable seeded test database.
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { testDatabaseUrl } from '../tests/helpers/test-database.mjs';

const url = testDatabaseUrl('WORKFLOW_TEST_DATABASE_URL');
const origin = new URL(process.env.TEST_ORIGIN);
assert.equal(origin.hostname, '127.0.0.1');
assert.ok(process.env.TEST_ARTIFACT_DIR);
const output = resolve(process.env.TEST_ARTIFACT_DIR);
await mkdir(output, { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
const token = randomUUID(),
  hash = createHash('sha256').update(token).digest('hex');
let browser;
try {
  const {
    rows: [demo],
  } = await db.query("SELECT id FROM users WHERE username='alex.demo'");
  assert.ok(demo, 'Requires tests/helpers/demo.mjs fixtures');
  const uid = demo.id;
  const {
    rows: [shared],
  } = await db.query("SELECT id FROM books WHERE owner_id=$1 AND kind='shared' LIMIT 1", [uid]);
  await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES($1,$2,now()+interval '30 minutes')", [
    hash,
    uid,
  ]);
  const lang = process.env.APP_LANGUAGE || 'zh-CN';
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TEST_CHROMIUM_PATH ? { executablePath: process.env.TEST_CHROMIUM_PATH } : {}),
  });
  const directory = new URL('../tests/browser/workflows/', import.meta.url);
  const only = new Set(process.argv.slice(2));
  const cases = (await readdir(directory)).filter(
    f => f.endsWith('.mjs') && (!only.size || only.has(f.slice(0, -4))),
  );
  assert.ok(cases.length);
  for (const f of cases) {
    const { run } = await import(new URL(f, directory));
    for (const w of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width: w, height: w < 600 ? 844 : 960 },
        isMobile: w < 600,
        hasTouch: w < 600,
        locale: lang,
        timezoneId: 'Asia/Shanghai',
        reducedMotion: 'reduce',
      });
      await context.addCookies([{ name: 'bubu_session', value: token, domain: '127.0.0.1', path: '/' }]);
      const page = await context.newPage(),
        errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('response', r => {
        if (r.status() >= 400 && r.url().includes('/api/'))
          errors.push(r.status() + ' ' + new URL(r.url()).pathname);
      });
      page.setDefaultTimeout(15000);
      const go = async path => {
        await page.goto(origin.origin + path, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await page.locator('#primary-navigation').waitFor({ state: 'attached', timeout: 60000 });
        await page.waitForLoadState('networkidle');
      };
      const shot = async name => {
        await page.evaluate(() => document.fonts.ready);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow < 2, 'Horizontal overflow at ' + name);
        await page.screenshot({ path: resolve(output, lang + '-' + w + '-' + name + '.png') });
      };
      try {
        await run({ page, context, go, shot, db, uid, book: shared.id, w, lang, origin: origin.origin });
        assert.deepEqual(errors, []);
        console.log(f, lang, w, 'passed');
      } catch (e) {
        await page.screenshot({ path: resolve(output, lang + '-' + w + '-failure-' + f + '.png') });
        if (errors.length) console.error(errors.slice(0, 3));
        throw e;
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser?.close();
  await db.query('DELETE FROM sessions WHERE id=$1', [hash]);
  await db.end();
}
