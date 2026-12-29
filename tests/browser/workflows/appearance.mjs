import assert from 'node:assert/strict';
export async function run({ page, context, go, shot, lang, origin }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const ctl = (role, a, b) => page.getByRole(role, { name: t(a, b), exact: true }).first();
  const click = (a, b) => ctl('button', a, b).click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await go('/me');
  const theme = ctl('tab', '外观主题', 'Theme');
  await theme.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await ctl('checkbox', '节日与季节装饰', 'Seasonal decorations').check();
  await ctl('checkbox', '使用静态角色', 'Use still characters').check();
  await ctl('checkbox', '减少动态效果', 'Reduce motion').check();
  await page.locator('html[data-motion="reduce"]').waitFor();
  await go('/');
  const bear = page.locator('[data-scene="greeting"]');
  await bear.locator('svg').waitFor();
  assert.match(await bear.locator('img').getAttribute('src'), /\.png$/);
  await shot('season');
  await go('/analysis');
  await ctl('tab', '回顾', 'Review').click();
  await page.locator('[data-scene="month"]').waitFor();
  await click('范围与口径', 'Period & scope');
  await click('自定义', 'Custom');
  await click('今年', 'This year');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: t('完成选择', 'Done'), exact: true })
    .last()
    .click();
  await ctl('tab', '回顾', 'Review').click();
  await page.locator('[data-scene="year"]').waitFor();
  const heading = page.getByRole('heading', { name: t('年度消费地图', 'Annual spending map') });
  await heading.scrollIntoViewIfNeeded();
  await shot('year');
  await page
    .getByRole('button', { name: /查看 \d{4}-\d\d 明细|See entries for/ })
    .first()
    .click();
  await page
    .getByRole('dialog')
    .getByText(/净支出|Net/)
    .first()
    .waitFor();
  await page.keyboard.press('Escape');
  await go('/me');
  await theme.click();
  async function switchTheme(a, b) {
    const saved = page.waitForResponse(
      response => new URL(response.url()).pathname === '/api/me' && response.request().method() === 'PATCH',
    );
    await click(a, b);
    assert.equal((await saved).status(), 200);
    await page.waitForFunction(
      () =>
        document.querySelector('[role=tab][aria-selected="true"]') &&
        document.querySelectorAll('[aria-pressed=true]:disabled').length === 0,
    );
  }
  await switchTheme('极简清爽', 'Minimal');
  await page.locator('html[data-theme="minimal"]').waitFor();
  await page.waitForLoadState('networkidle', { timeout: 7000 }).catch(() => {});
  await context.addCookies([{ name: 'tally_mode', value: 'dark', url: origin }]);
  await go('/');
  assert.equal(await page.locator('[data-scene]').count(), 0);
  assert.equal(await page.locator('html').getAttribute('data-mode'), 'dark');
  await shot('minimal-dark');
  await go('/me');
  await theme.click();
  await switchTheme('小熊陪伴', 'Bear companion');
  await page.locator('html[data-theme="bear"]').waitFor();
  await ctl('checkbox', '使用静态角色', 'Use still characters').uncheck();
  await ctl('checkbox', '减少动态效果', 'Reduce motion').uncheck();
  await page.locator('html[data-motion="auto"]').waitFor();
  await page.waitForFunction(() => /(?:^|; )tally_display=d(?:;|$)/.test(document.cookie));
  await go('/');
  await page.locator('[data-scene="greeting"] img[src$=".gif"]').waitFor();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('[data-scene="greeting"] img[src$=".png"]').waitFor();
}
