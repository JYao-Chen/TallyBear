import assert from 'node:assert/strict';
export async function run({ page, context, go, lang, shot, origin, w }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const retry = page.getByRole('button', { name: t('重试', 'Retry'), exact: true }).first();
  await page.route('**/api/books/*/report?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('compact') === '1') await route.abort('failed');
    else await route.continue();
  });
  await go('/entries');
  await retry.waitFor();
  await shot('retry');
  await page.unroute('**/api/books/*/report?*');
  await retry.click();
  await page.locator('#analysis-records button[data-gestures]').first().waitFor();
  const manifest = await page.locator('link[rel=manifest]').getAttribute('href');
  const response = await page.request.get(origin + manifest);
  const data = await response.json();
  assert.equal(data.display, 'standalone');
  assert.ok(data.shortcuts.some(v => v.url === '/entry?mode=manual'));
  const registered = await page.evaluate(async () => !!(await navigator.serviceWorker?.getRegistration()));
  if (registered) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    assert.equal(
      await page.evaluate(() => caches.keys().then(values => values.some(v => v.startsWith('tallybear')))),
      false,
    );
    await context.setOffline(true);
    await page.goto(origin + '/wallets', { waitUntil: 'domcontentloaded' });
    await page
      .getByText(/网络已断开|Offline/)
      .first()
      .waitFor();
    await shot('pwa');
    await context.setOffline(false);
    await page.locator('a').first().click();
    await page.locator('#primary-navigation').waitFor({ state: 'attached', timeout: 45000 });
  } else if (process.env.WORKFLOW_TEST_DATABASE_URL) assert.fail('Missing production service worker on ' + w);
}
