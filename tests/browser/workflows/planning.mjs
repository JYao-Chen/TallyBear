import assert from 'node:assert/strict';
export async function run({ page, go, shot, lang, w }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const button = (a, b) => page.getByRole('button', { name: t(a, b), exact: true }).first();
  const title = 'Studio-' + w;
  await go('/analysis/budget');
  await button('新建周期预算', 'Create periodic budget').click();
  const form = page.getByRole('dialog', { name: t('新建周期预算', 'Create periodic budget') });
  await form.getByRole('textbox', { name: t('预算名称', 'Budget name') }).fill(title);
  await form.getByRole('spinbutton').fill('20');
  await form.getByRole('textbox', { name: t('每期预算', 'Amount per period') }).fill('123.45');
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: t('保存预算', 'Save budget') }).click();
  await form.waitFor({ state: 'hidden' });
  await page.getByText(title, { exact: true }).first().scrollIntoViewIfNeeded();
  await shot('period');
  await go('/wallets');
  await page
    .getByRole('button', { name: /信用卡|Credit card/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /账单周期|billing cycle/ })
    .first()
    .click();
  const cycle = page.getByRole('dialog', { name: t('信用账单', 'Credit statement') });
  await cycle.getByRole('spinbutton').first().fill('15');
  await cycle.getByRole('spinbutton').last().fill('4');
  await button('保存账单周期', 'Save cycle').click();
  await page
    .getByText(/已出账待还|Billed outstanding/)
    .first()
    .waitFor();
  await shot('credit');
  await page.keyboard.press('Escape');
  await page
    .getByRole('button', { name: /30 .*可支配余额|Estimated available balance/ })
    .first()
    .click();
  const slider = page.getByRole('slider').first();
  await slider.fill('35');
  assert.equal(await slider.inputValue(), '35');
  await go('/family');
  await button('新建目标', 'Create goal').click();
  await page.getByRole('textbox', { name: t('目标名称', 'Goal name') }).fill(title);
  await page.getByRole('textbox', { name: t('目标金额', 'Target amount') }).fill('5000');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: t('保存', 'Save'), exact: true })
    .click();
  const item = page.locator('article').filter({ hasText: title }).first();
  await item.getByRole('button', { name: t('更新我的进度', 'Update my savings') }).click();
  await page.getByRole('textbox', { name: t('本人累计预留金额', 'My total saved') }).fill('1200');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: t('保存', 'Save'), exact: true })
    .click();
  await item.getByText(/1,200/).first().waitFor();
  await shot('saving');
}
