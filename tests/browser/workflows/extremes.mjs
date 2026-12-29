import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { month } from '../../helpers/demo.mjs';
export async function run({ page, db, uid, book, go, shot, lang }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const button = (a, b) => page.getByRole('button', { name: t(a, b), exact: true }).first();
  const prefix = randomUUID().slice(0, 7);
  const merchant = 'Shop-' + prefix + '-国内外大型百货与生活用品超市'.repeat(6);
  const title = 'Order-' + prefix + '-'.padEnd(50, '9');
  const category = 'Category-' + prefix + '-';
  const id = randomUUID();
  const wallet = (await db.query("select id from accounts where owner_id=$1 and type='cash' limit 1", [uid]))
    .rows[0].id;
  await db.query(
    "insert into category_preferences(user_id,name,icon,position) select $1,$2::text||i,'🍎',300+i from generate_series(1,132) i",
    [uid, category],
  );
  await db.query(
    "insert into transactions(id,account_id,book_id,kind,amount,date,title,payee,category,created_by) VALUES($1,$2,$3,'expense',99999999999,$4,$5,$6,$7,$8)",
    [id, wallet, book, month + '-28', title, merchant, category + '132', uid],
  );
  try {
    await go('/');
    await page
      .getByText(/1,000,|999,99/)
      .first()
      .waitFor();
    await shot('large-home');
    await go('/entries');
    const search = page
      .locator('#analysis-records')
      .getByRole('textbox', { name: t('搜索流水', 'Search transactions') });
    await search.fill(prefix);
    const row = page.getByRole('button', { name: new RegExp('Order-' + prefix) }).first();
    await row.waitFor();
    await shot('large-list');
    await row.click();
    await page.getByRole('dialog').getByText(merchant, { exact: true }).first().waitFor();
    await shot('large-detail');
    await page.keyboard.press('Escape');
    await search.fill('empty-row-' + prefix);
    await page.getByText(t('暂无匹配流水', 'No matching entries')).first().waitFor();
    await button('清除筛选', 'Clear filters').click();
    assert.equal(await search.inputValue(), '');
    await go('/analysis');
    await button('钱包资金流', 'Wallet cash flow').click();
    const change = page
      .locator('summary')
      .filter({ hasText: /净资产变化|Net worth change/ })
      .first();
    await change.click();
    await change.evaluate(node => node.scrollIntoView({ block: 'start' }));
    await shot('worth');
    await go('/entry?mode=manual');
    await page
      .getByRole('button', { name: /^(全部 \d+ 类|All \d+)$/ })
      .first()
      .click();
    const sheet = page.getByRole('dialog').last();
    assert.ok((await sheet.getByRole('button').count()) < 60, 'Unbounded choice DOM');
    await sheet
      .getByRole('textbox')
      .first()
      .fill(category + '132');
    await sheet.getByRole('button', { name: new RegExp(category + '132') }).waitFor();
    await shot('large-choices');
    await page.keyboard.press('Escape');
  } finally {
    await db.query('delete from transactions where id=$1 and book_id=$2', [id, book]);
    await db.query('delete from category_preferences where user_id=$1 and name like $2', [
      uid,
      category + '%',
    ]);
  }
}
