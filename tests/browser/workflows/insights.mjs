import assert from 'node:assert/strict';
export async function run({ page, go, shot, lang }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const b = (a, e) => page.getByRole('button', { name: t(a, e), exact: true }).first();
  await go('/');
  await shot('home');
  await b('自定义首页', 'Customize home').click();
  const up = b('上移 快速记账', 'Move Quick entry up');
  await up.click();
  await up.click();
  await page.keyboard.press('Escape');
  await go('/');
  assert.equal(await page.locator('[data-module]').first().getAttribute('data-module'), 'quick');
  await b('自定义首页', 'Customize home').click();
  await b('下移 快速记账', 'Move Quick entry down').click();
  await b('下移 快速记账', 'Move Quick entry down').click();
  await page.keyboard.press('Escape');
  await go('/analysis');
  await page.getByRole('tab', { name: t('洞察', 'Patterns'), exact: true }).click();
  const amount = page.getByRole('textbox', { name: t('大额下限', 'Large purchase minimum') });
  await amount.fill('80');
  await page.getByRole('textbox', { name: t('小额上限', 'Small purchase maximum') }).fill('30');
  await shot('patterns');
  await page
    .getByRole('button', { name: /大额消费|Large purchases/ })
    .first()
    .click();
  await page
    .getByRole('dialog')
    .getByText(/净支出|Net/)
    .first()
    .waitFor();
  await page.keyboard.press('Escape');
  await go('/analysis/budget');
  await page
    .getByText(/按消费速度预测月末支出|Projected month-end spend/)
    .first()
    .click();
  await page.getByText(t('本月剩余周期扣款', 'Remaining scheduled payments'), { exact: true }).waitFor();
  await shot('projection');
  await go('/wallets/plans');
  await page
    .getByText(t('未来九十天个人扣款日历', 'Upcoming personal payments · 90 days'), { exact: true })
    .click();
  await b('下个月', 'Next month').click();
  await shot('upcoming');
}
