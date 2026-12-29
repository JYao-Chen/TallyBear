import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
export async function run({ page, go, shot, db, book, uid, lang }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const title = 'Library ' + randomUUID(),
    id = randomUUID();
  await db.query('insert into finance_conversations(id,user_id,book_id,title) values($1,$2,$3,$4)', [
    id,
    uid,
    book,
    title,
  ]);
  const term = randomUUID();
  await db.query(
    "insert into finance_turns(id,conversation_id,question,answer,artifacts,status) values($1,$2,'History',$3,$4,'complete')",
    [
      randomUUID(),
      id,
      term,
      {
        analysisBooks: [{ id: book, name: 'Test' }],
        restricted: true,
        includePrior: false,
        charts: [],
        drafts: [],
        tools: [],
      },
    ],
  );
  try {
    await go('/assistant');
    const button = (a, b) => page.getByRole('button', { name: t(a, b), exact: true }).first();
    await button('打开对话历史和报告', 'Open conversation history and reports').click();
    await page.getByRole('searchbox').first().fill(term);
    await page.getByText(title, { exact: true }).first().click();
    await page.locator('article[data-hit]').getByText(term).first().waitFor();
    await shot('history-result');
    await page
      .getByRole('button', { name: /分析范围|Analysis scope/ })
      .first()
      .click();
    const prior = page.getByRole('checkbox', { name: /引用本次范围|Include prior/ });
    assert.equal(await prior.isChecked(), false);
    await shot('scope');
    await page.keyboard.press('Escape');
    await go('/analysis');
    await button('追问这张图', 'Ask about this chart').click();
    await page
      .getByText(/已带入筛选条件|Filters attached/)
      .first()
      .waitFor();
    assert.ok(
      (
        await page
          .getByRole('textbox', { name: t('给财务助手发送消息', 'Send a message to the finance assistant') })
          .inputValue()
      ).length > 12,
    );
    await shot('follow-chart');
    assert.equal(
      (
        await db.query("select count(*) from ai_jobs where user_id=$1 and status in ('queued','running')", [
          uid,
        ])
      ).rows[0].count,
      '0',
    );
  } finally {
    await db.query('delete from finance_conversations where id=$1 and user_id=$2', [id, uid]);
  }
}
