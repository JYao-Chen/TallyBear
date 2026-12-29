import assert from 'node:assert/strict';
export async function run({ page, go, shot, lang, book, db }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const click = (a, b) =>
    page
      .getByRole('button', { name: t(a, b), exact: true })
      .first()
      .click();
  const source = t('鲜牛奶 1L', 'Fresh milk 1L');
  const editor = page.getByRole('dialog', { name: t('商品与商家纠错', 'Edit products and merchants') });
  async function choose() {
    await click('商品与商家纠错', 'Edit products and merchants');
    await editor.getByRole('textbox', { name: t('搜索原名或别名', 'Search names and aliases') }).fill(source);
    await editor.getByRole('checkbox', { name: source, exact: true }).check();
  }
  const fixture = await db.query(
    "select id,line_items from transactions where book_id=$1 and order_id='DEMO-0010'",
    [book],
  );
  const row = fixture.rows[0];
  await db.query('update transactions set line_items=$2 where id=$1', [
    row.id,
    JSON.stringify([
      { name: source, quantity: 2, amount: 3180 },
      { name: 'Veg', quantity: 1, amount: 3200 },
    ]),
  ]);
  try {
    await go('/analysis/products');
    await choose();
    await editor.getByRole('textbox', { name: /合并显示名称|Display name for/ }).fill('Farm milk');
    await editor.getByRole('spinbutton', { name: t('每份规格', 'Size per pack') }).fill('1.5');
    await shot('catalog');
    await click('保存纠错', 'Save corrections');
    await editor.waitFor({ state: 'hidden' });
    await page
      .getByRole('button', { name: /Farm milk/ })
      .first()
      .click();
    await click('每 L', 'Per L');
    await page.getByText(t('累计商品支出', 'Total item spend')).waitFor();
    const money = await page.getByText(t('最低单价', 'Lowest price')).locator('..').innerText();
    assert.match(money, /10\.60/);
    await shot('price');
    await click('商品列表', 'Products');
    await choose();
    await click('恢复原名和规格', 'Restore original names and sizes');
    await editor.waitFor({ state: 'hidden' });
    await page.getByText(source, { exact: true }).first().waitFor();
    await click('生活成本指数', 'Cost of living index');
    await page.getByText(/需要至少两种|At least two products/).waitFor();
  } finally {
    await db.query('update transactions set line_items=$2 where id=$1', [
      row.id,
      JSON.stringify(row.line_items),
    ]);
  }
}
