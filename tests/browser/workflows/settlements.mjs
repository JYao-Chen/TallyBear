import assert from 'node:assert/strict';
export async function run({ page, go, shot, lang }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const button = (a, b) => page.getByRole('button', { name: t(a, b), exact: true }).first();
  const split = button('活动分摊与结算', 'Split and settle');
  const dialog = page.getByRole('dialog').last();
  await go('/analysis/activities');
  await page.getByRole('button', { name: /周末山海之旅|Coast & hills weekend/ }).click();
  await page.getByRole('progressbar', { name: t('活动预算使用进度', 'Activity budget usage') }).waitFor();
  await split.click();
  await button('按比例', 'By ratio').click();
  await dialog.getByRole('textbox', { name: t('成员 2', 'Person 2') }).fill('Alex B');
  await dialog
    .getByRole('textbox', { name: t('份数', 'Weight') })
    .last()
    .fill('2');
  await dialog.getByRole('checkbox').first().check();
  await button('保存分摊与结算', 'Save split and settlements').click();
  await dialog.getByText(t('已保存我的分摊记录', 'Your split has been saved')).waitFor();
  await shot('settlement');
  await page.keyboard.press('Escape');
  await split.click();
  await dialog.getByRole('checkbox').first().waitFor();
  assert.ok(await dialog.getByRole('checkbox').first().isChecked());
  await page.keyboard.press('Escape');
  await button('加入已有交易', 'Add existing entry').click();
  await dialog
    .locator('summary')
    .filter({ hasText: /推荐加入|Suggested entries/ })
    .click();
  await dialog
    .getByRole('textbox', { name: t('商家名称包含', 'Merchant contains') })
    .fill(t('生活小店', 'Neighborhood store'));
  const save = button('保存规则', 'Save rule');
  if (await save.isEnabled()) await save.click();
  await dialog
    .getByText(/商家规则|Merchant rule/)
    .first()
    .waitFor();
  await shot('suggestion');
  await page.keyboard.press('Escape');
  await go('/family');
  await button('费用分担 / AA', 'Expense splitting').click();
  await page
    .getByRole('button', { name: /设置费用分担|Split an expense/ })
    .first()
    .click();
  await dialog
    .getByText(/早餐与咖啡|Breakfast & coffee/)
    .first()
    .click();
  await button('按比例', 'By ratio').click();
  await dialog
    .getByRole('textbox', { name: /份数|Weight/ })
    .last()
    .fill('2');
  await shot('shares');
  await button('保存分担', 'Save shares').click();
  await page
    .getByRole('heading', { name: /家庭待结算|Family settlements due/ })
    .first()
    .waitFor();
}
