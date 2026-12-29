import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { month } from '../../helpers/demo.mjs';

export async function run({ page, go, lang, db, book, uid, shot }) {
  const t = (zh, en) => (lang === 'en' ? en : zh);
  await go('/entries');
  const records = page.locator('#analysis-records');
  const field = records.getByRole('textbox', { name: t('搜索流水', 'Search transactions') });
  const q = t('生活小店', 'Neighborhood store');
  await field.fill(q);
  const matches = await page.waitForResponse(
    r => new URL(r.url()).pathname.endsWith('/report') && new URL(r.url()).searchParams.get('q') === q,
  );
  assert.equal(matches.status(), 200);
  await records.getByRole('button', { name: t('下一页', 'Next'), exact: true }).click();
  await records.getByText(/11–20 \/ /).waitFor();
  await page.evaluate(() => window.scrollTo(0, 220));
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => window.scrollY);
  assert.ok(before > 100, 'test should scroll list before leaving');
  const nav = page.getByRole('link', { name: t('对账中心', 'Reconciliation'), exact: true }).first();
  await nav.evaluate(el => el.click());
  await page.waitForURL('**/entries/reconcile');
  await page.goBack();
  await field.waitFor();
  assert.equal(await field.inputValue(), q);
  await records.getByText(/11–20 \/ /).waitFor();
  await page.waitForTimeout(350);
  assert.ok((await records.innerText()).match(/11\D{1,3}20/));
  const after = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(before - after) < 4, 'scroll restoration: ' + before + ' -> ' + after);
  await shot('navigation');
  await go('/');
  const wallet = (await db.query("SELECT id FROM accounts WHERE owner_id=$1 AND type='cash' LIMIT 1", [uid]))
    .rows[0].id;
  const id = randomUUID(),
    title = 'Sync-' + id.slice(-8);
  await db.query(
    "INSERT INTO transactions(id,book_id,account_id,kind,amount,date,title,payee,category,created_by) VALUES($1,$2,$3,'expense',777,$4,$5,'Sync','Other',$6)",
    [id, book, wallet, month + '-28', title, uid],
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText(title, { exact: true }).first().waitFor();
  await db.query('UPDATE transactions SET deleted=true WHERE id=$1', [id]);
}
