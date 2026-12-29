import assert from 'node:assert/strict';
export async function run({ page, context, go, lang, shot, w, db, book, uid }) {
  const en = lang === 'en',
    button = (z, e) => page.getByRole('button', { name: en ? e : z, exact: true }).first();
  const name = 'offline-' + w;
  await go('/entry');
  await button('手动填写', 'Fill manually').click();
  const title = page.getByRole('textbox', { name: en ? 'Transaction title' : '账目标题', exact: true });
  await title.waitFor();
  await context.setOffline(true);
  await title.fill(name);
  await page.waitForTimeout(750);
  const key = 'tallybear:pending:' + uid + '/' + book + '/manual';
  assert.equal(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).value.title, key), name);
  await shot('offline');
  await context.setOffline(false);
  await page.waitForFunction(k => !localStorage.getItem(k), key);
  const stored = (
    await db.query("SELECT value FROM entry_drafts WHERE book_id=$1 AND user_id=$2 AND section='manual'", [
      book,
      uid,
    ])
  ).rows[0];
  assert.equal(stored.value.title, name);
  await go('/entry');
  await button('手动填写', 'Fill manually').click();
  assert.equal(await title.inputValue(), name);
  await title.fill('');
  await page.waitForFunction(k => !localStorage.getItem(k), key);
}
