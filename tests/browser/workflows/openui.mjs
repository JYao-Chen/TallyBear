import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
export async function run({ page, db, uid, book, lang, go, shot, origin }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const click = (a, b) =>
    page
      .getByRole('button', { name: t(a, b), exact: true })
      .first()
      .click();
  const id = randomUUID(),
    turn = randomUUID(),
    chartId = randomUUID(),
    title = 'Analysis ' + id;
  const rows = (
    await db.query(
      "SELECT id,date::text AS day,line_items FROM transactions WHERE book_id=$1 AND order_id IN ('DEMO-0010','DEMO-0022') order by date",
      [book],
    )
  ).rows;
  assert.equal(rows.length, 2);
  const from = rows[0].day.slice(0, 7) + '-01',
    to = rows[0].day.slice(0, 7) + '-28';
  for (const [i, row] of rows.entries())
    await db.query('UPDATE transactions SET line_items=$2 WHERE id=$1', [
      row.id,
      JSON.stringify([
        { name: 'Milk 250ml×4', quantity: 2, amount: 3200 + 200 * i, unitPrice: 1600 + 100 * i },
        { name: 'Fresh corn', quantity: 1, unitPrice: 3180 - 200 * i, amount: 3180 - 200 * i },
      ]),
    ]);
  const endpoint =
    origin + '/api/books/' + book + '/report?from=' + from + '&to=' + to + '&kind=net_expense&basis=cashflow';
  const initial = await (await page.request.get(endpoint)).json();
  const chart = {
    id: chartId,
    type: 'bar',
    metric: 'net_expense',
    title: 'Food report',
    unit: lang === 'en' ? 'USD' : 'CNY',
    from,
    to,
    dimension: 'category',
    books: [book],
    filters: { from, to, kind: 'net_expense', basis: 'cashflow', bookIds: [book] },
    panels: ['filters', 'summary', 'table', 'scenario', 'compare', 'trend', 'details', 'product', 'report'],
    data: initial.categories.map(x => ({ name: x.name, value: x.value / 100 })),
  };
  const artifact = { charts: [chart], analysisBooks: [{ id: book, name: 'Demo' }], tools: [], drafts: [] };
  await db.query('insert into finance_conversations(id,user_id,book_id,title) values($1,$2,$3,$4)', [
    id,
    uid,
    book,
    title,
  ]);
  await db.query(
    "insert into finance_turns(id,conversation_id,question,answer,status,artifacts) values($1,$2,'Compare','', 'running',$3)",
    [turn, id, { ...artifact, charts: [] }],
  );
  async function load() {
    await go('/assistant');
    await click('打开对话历史和报告', 'Open conversation history and reports');
    await page.getByText(title, { exact: true }).first().click();
  }
  try {
    await load();
    await db.query("update finance_turns set answer='Reading evidence',artifacts=$2 where id=$1", [
      turn,
      artifact,
    ]);
    await page.getByRole('figure', { name: 'Food report' }).first().waitFor({ timeout: 30000 });
    await db.query("update finance_turns set answer=$2,status='complete' where id=$1", [
      turn,
      'Verified [[chart:' + chartId + ']]',
    ]);
    await page.getByRole('button', { name: t('保存当前视图', 'Save this view') }).waitFor();
    const amount = page.getByRole('textbox', { name: t('最低金额', 'Minimum amount'), exact: true });
    await amount.fill('50.00');
    await page.getByRole('textbox', { name: t('最高金额', 'Maximum amount'), exact: true }).fill('200');
    await click('更新图表', 'Update chart');
    await page
      .getByRole('figure', { name: /筛选结果|Filtered results/ })
      .first()
      .waitFor();
    const totals = page.getByLabel(t('金额汇总', 'Totals')).first();
    await totals.waitFor();
    const filtered = await (await page.request.get(endpoint + '&min=5000&max=20000')).json();
    assert.match(await totals.innerText(), new RegExp(String(filtered.totals.count)));
    const search = page.getByRole('textbox', { name: t('筛选数据点', 'Filter data points') });
    await search.fill('Demo');
    const budget = page.getByRole('slider').first();
    await budget.fill('35');
    await page.getByRole('textbox', { name: t('预计收入', 'Expected income') }).fill('9000');
    await page.getByRole('textbox', { name: t('额外购买', 'Extra purchases') }).fill('2000');
    await page.getByText(t('模拟结余', 'Simulated surplus'), { exact: true }).scrollIntoViewIfNeeded();
    await shot('scenario');
    const product = page.getByRole('combobox', { name: t('选择商品', 'Select product') });
    await product.selectOption('Milk 250ml×4');
    await page
      .getByText(/16\.50/)
      .first()
      .waitFor();
    await product.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await shot('prices-openui');
    await click('保存当前视图', 'Save this view');
    await page
      .getByRole('button', { name: t('已保存', 'Saved'), exact: true })
      .first()
      .waitFor();
    const view = (await db.query('select artifacts from finance_turns where id=$1', [turn])).rows[0].artifacts
      .views[chartId];
    assert.equal(view.saving, 35);
    assert.equal(view.range.min, 5000);
    assert.equal(view.extra, 200000);
    assert.equal(view.product, 'Milk 250ml×4');
    await load();
    assert.equal(await amount.inputValue(), '50');
    assert.equal(await budget.inputValue(), '35');
    assert.equal(await search.inputValue(), 'Demo');
    await amount.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await shot('filters-openui');
    assert.equal(
      await page
        .getByRole('button', { name: /组合视图|追问这张图|Choose panels|Ask about this chart/ })
        .count(),
      0,
    );
  } finally {
    await db.query('delete from finance_conversations where id=$1 and user_id=$2', [id, uid]);
    for (const row of rows)
      await db.query('update transactions set line_items=$2 where id=$1', [
        row.id,
        JSON.stringify(row.line_items),
      ]);
  }
}
