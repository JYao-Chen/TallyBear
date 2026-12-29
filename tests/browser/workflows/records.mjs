import assert from 'node:assert/strict';
export async function run({ page, go, shot, w, lang, context }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const button = (a, b) => page.getByRole('button', { name: t(a, b), exact: true }).first();
  await go('/entries');
  const first = page.locator('#analysis-records button[data-gestures]').first();
  await first.waitFor();
  if (w < 700) {
    await first.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 220,
      clientY: 123,
      pointerId: 3,
    });
    await first.dispatchEvent('pointermove', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 118,
      clientY: 123,
      pointerId: 3,
    });
  } else await first.click({ button: 'right' });
  await button('收藏与单据', 'Save & documents').click();
  const sheet = page.getByRole('dialog', { name: t('我的单据', 'My documents'), exact: true });
  await sheet.getByRole('checkbox').check();
  await sheet
    .getByRole('textbox', { name: t('耐用品名称或型号', 'Durable item or model') })
    .fill('Fixture ' + w);
  await sheet.getByRole('textbox', { name: t('发票号码', 'Invoice reference') }).fill('Sample-' + w);
  if (await sheet.locator('input[type=file]').count())
    await sheet.locator('input[type=file]').setInputFiles('tests/fixtures/itemized-receipt.png');
  await sheet.getByRole('link', { name: t('查看发票', 'View invoice') }).waitFor();
  await shot('document');
  await button('保存单据', 'Save documents').click();
  await sheet.waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await go('/entries/records');
  await page
    .getByText('Fixture ' + w, { exact: false })
    .first()
    .click();
  await button('收藏与单据', 'Save & documents').waitFor();
  if (w >= 960) {
    await button('并排查看', 'Dock beside records').click();
    await page.locator('dialog[data-docked]').waitFor();
    await shot('docked');
  }
  const [next] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: t('新窗口查看', 'Open in new window') }).click(),
  ]);
  await next
    .getByRole('dialog', { name: t('这笔小记录', 'Transaction details') })
    .first()
    .waitFor({ timeout: 30000 });
  assert.ok(new URL(next.url()).searchParams.get('transaction'));
  await next.close();
}
