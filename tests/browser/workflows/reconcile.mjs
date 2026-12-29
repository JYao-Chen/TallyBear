import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
export async function run({ page, go, shot, lang, db }) {
  const en = lang === 'en',
    t = (a, b) => (en ? b : a);
  await go('/entries/reconcile');
  const by = name => page.getByRole('button', { name, exact: true }).first();
  const ref = randomUUID();
  await by(t('粘贴表格', 'Paste table')).click();
  const row = t(
    '2026-12-01,支出,51.22,咖啡店,餐饮,微信钱包,',
    '2026-12-01,expense,51.22,Corner Cafe,Meals,Daily wallet,',
  );
  await page.getByRole('textbox', { name: t('账单内容', 'Statement rows') }).fill(row + ref);
  await by(t('预览并核对', 'Preview and review')).click();
  await by(t('标为补录 1 笔', 'Mark 1 to add')).click();
  await by(t('确认处理结果', 'Confirm decisions')).waitFor();
  await page.waitForFunction(
    label => [...document.querySelectorAll('button')].some(b => b.textContent === label && !b.disabled),
    t('确认处理结果', 'Confirm decisions'),
  );
  await shot('statement-ready');
  await page.reload({ waitUntil: 'networkidle', timeout: 60000 });
  await page
    .getByRole('button')
    .filter({ hasText: t('共 1 笔，待处理 0 笔', '1 entries · 0 pending') })
    .first()
    .click();
  await by(t('确认处理结果', 'Confirm decisions')).click();
  const confirm = () =>
    page
      .getByRole('dialog')
      .getByRole('button', { name: t('确认', 'Confirm'), exact: true })
      .click();
  await confirm();
  const count = async () =>
    Number(
      (await db.query('SELECT count(*) FROM transactions WHERE external_id=$1 AND NOT deleted', [ref]))
        .rows[0].count,
    );
  await by(t('撤销本批新增', 'Reverse new entries')).waitFor();
  assert.equal(await count(), 1);
  await by(t('撤销本批新增', 'Reverse new entries')).click();
  await shot('statement-undo');
  await confirm();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(await count(), 0);
}
