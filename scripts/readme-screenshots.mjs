import { migrate } from './migrate.mjs';
import { month, seed } from '../tests/helpers/demo.mjs';
// Real app + disposable PostgreSQL. Never loads production configuration or calls AI.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';

const root = process.cwd(),
  output = resolve(process.env.SCREENSHOT_DIR || 'docs/screenshots/v2');
const runtime = process.env.SCREENSHOT_RUNTIME;
assert.ok(runtime, 'Set SCREENSHOT_RUNTIME to a disposable build directory');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const translations = JSON.parse(await readFile('src/lib/locales/en.json', 'utf8'));
const container = 'tallybear-readme-' + Date.now(),
  password = randomBytes(20).toString('hex');
const services = [],
  captures = [],
  errors = [],
  untranslated = [],
  clips = [];
let browser;
await mkdir(output, { recursive: true });
await mkdir(runtime, { recursive: true });
await cp('.next/standalone', runtime, { recursive: true });
await cp('.next/static', resolve(runtime, '.next/static'), { recursive: true });
await cp('public', resolve(runtime, 'public'), { recursive: true });
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const pause = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn) {
  for (let n = 0; n < 60; n++) {
    try {
      if (await fn()) return;
    } catch {}
    await pause(500);
  }
  throw Error('Local screenshot service did not become ready');
}
try {
  docker(
    'run',
    '-d',
    '--name',
    container,
    '--label',
    'tallybear.task=readme-screenshots',
    '-e',
    'POSTGRES_PASSWORD=' + password,
    '-p',
    '127.0.0.1::5432',
    '--tmpfs',
    '/var/lib/postgresql/data',
    process.env.SCREENSHOT_POSTGRES_IMAGE || 'pgvector/pgvector:0.8.2-pg16',
  );
  const port = docker('port', container, '5432/tcp').split(':').at(-1);
  await waitFor(() => {
    try {
      // TCP only: during initdb the temporary server answers on the socket, then restarts.
      return docker('exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres').includes(
        'accepting',
      );
    } catch {
      return false;
    }
  });
  const admin = new pg.Client({
    connectionString: `postgres://postgres:${password}@127.0.0.1:${port}/postgres`,
  });
  await admin.connect();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TEST_CHROMIUM_PATH ? { executablePath: process.env.TEST_CHROMIUM_PATH } : {}),
  });
  const basePort = Number(process.env.SCREENSHOT_BASE_PORT || 3126);
  for (const [lang, httpPort] of [
    ['zh-CN', basePort],
    ['en', basePort + 1],
  ]) {
    if (process.env.SCREENSHOT_LOCALE && process.env.SCREENSHOT_LOCALE !== lang) continue;
    const database = lang === 'en' ? 'readme_en_test' : 'readme_zh_test';
    await admin.query('CREATE DATABASE ' + database);
    const databaseUrl = `postgres://postgres:${password}@127.0.0.1:${port}/${database}`;
    const db = new pg.Client({ connectionString: databaseUrl });
    await db.connect();
    const fixture = await seed(db, lang);
    await db.end();
    if (process.env.CHAT_AUDIT_ONLY || process.env.CARD_AUDIT_ONLY)
      console.log(
        execFileSync(resolve(root, 'node_modules/.bin/tsx'), ['--test', 'tests/assistant-books-db.test.ts'], {
          cwd: root,
          env: {
            ...process.env,
            CHAT_TEST_DATABASE_URL: databaseUrl,
            APP_LANGUAGE: lang,
            APP_CURRENCY: lang === 'en' ? 'USD' : 'CNY',
          },
          encoding: 'utf8',
        }),
      );
    if (process.env.FUNDS_AUDIT_ONLY)
      console.log(
        execFileSync(resolve(root, 'node_modules/.bin/tsx'), ['--test', 'tests/wallet-funds-db.test.ts'], {
          cwd: root,
          env: {
            ...process.env,
            FUNDS_TEST_DATABASE_URL: databaseUrl,
            APP_LANGUAGE: lang,
            APP_CURRENCY: lang === 'en' ? 'USD' : 'CNY',
          },
          encoding: 'utf8',
        }),
      );
    if (process.env.ANALYSIS_AUDIT_ONLY) {
      const costDB = lang === 'en' ? 'analysis_en_cost_test' : 'analysis_zh_cost_test';
      await admin.query('CREATE DATABASE ' + costDB);
      const costURL = `postgres://postgres:${password}@127.0.0.1:${port}/${costDB}`;
      const c = new pg.Client({ connectionString: costURL });
      await c.connect();
      await migrate(c);
      await c.end();
      console.log(
        execFileSync(resolve(root, 'node_modules/.bin/tsx'), ['tests/smoke/unified-report-smoke.ts'], {
          cwd: root,
          env: {
            ...process.env,
            SMOKE_DATABASE_URL: costURL,
            APP_LANGUAGE: lang,
            APP_CURRENCY: lang === 'en' ? 'USD' : 'CNY',
          },
          encoding: 'utf8',
        }),
      );
    }
    const origin = 'http://127.0.0.1:' + httpPort;
    const service = spawn(process.execPath, [resolve(runtime, 'server.js')], {
      cwd: runtime,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        HOSTNAME: '127.0.0.1',
        PORT: String(httpPort),
        DATABASE_URL: databaseUrl,
        APP_ORIGIN: origin,
        APP_LANGUAGE: lang,
        APP_CURRENCY: lang === 'en' ? 'USD' : 'CNY',
        ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        RECEIPT_DIR: resolve(runtime, 'receipts'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    services.push(service);
    service.stdout.on('data', () => {});
    service.stderr.on('data', b => {
      if (b.toString().includes('Error')) console.error(b.toString());
    });
    await waitFor(async () => {
      const response = await fetch(origin + '/api/health');
      return response.ok;
    });
    const t = zh => (lang === 'en' ? translations[zh] || zh : zh);
    for (const [device, width, height] of [
      ['desktop', 1440, 1000],
      ['mobile', 390, 844],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 1,
        isMobile: device === 'mobile',
        hasTouch: device === 'mobile',
        locale: lang,
        timezoneId: 'Asia/Shanghai',
        reducedMotion: 'reduce',
      });
      await context.addCookies([
        { name: 'bubu_session', value: fixture.token, domain: '127.0.0.1', path: '/' },
      ]);
      context.setDefaultTimeout(15000);
      context.setDefaultNavigationTimeout(20000);
      console.log('Starting', lang, device);
      const page = await context.newPage();
      page.on('pageerror', e => errors.push({ lang, device, error: e.message }));
      page.on('response', r => {
        if (r.url().includes('/api/') && r.status() >= 400) {
          const failure = { lang, device, status: r.status(), path: new URL(r.url()).pathname };
          errors.push(failure);
          console.warn('API failure', JSON.stringify(failure));
        }
      });
      await page.goto(origin);
      await page.locator('#primary-navigation').waitFor({ state: 'attached' });
      async function chooseOption(scope, label, option) {
        await scope.getByRole('button', { name: new RegExp('^' + t(label) + ':') }).click();
        await page
          .getByRole('dialog', { name: t(label), exact: true })
          .getByRole('button', { name: option, exact: true })
          .click();
      }
      async function settle() {
        await page.waitForLoadState('networkidle');
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        await page.waitForTimeout(600);
      }
      // Pages have URLs (src/lib/routes.ts); old labels are kept as names so the capture list reads the same.
      const paths = {
        我的账本: '/',
        流水: '/entries',
        收支分析: '/analysis',
        每月预算: '/analysis/budget',
        活动账: '/analysis/activities',
        资金资产: '/wallets',
        计划与分摊: '/wallets/plans',
        家庭管理: '/family',
        小熊对话: '/assistant',
        个人资料: '/me',
        账本设置: '/settings',
        账本管理: '/settings/books',
        用户管理: '/settings/users',
        使用说明: '/help',
        记一笔: '/entry',
      };
      async function navigate(name) {
        assert.ok(paths[name], 'No URL for ' + name);
        await page.goto(origin + paths[name]);
        await page.locator('#primary-navigation').waitFor({ state: 'attached' });
        await settle();
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      async function audit(key) {
        await settle();
        if (lang === 'en') {
          const text = await page.locator('body').innerText();
          const lines = text.split('\n').filter(line => /[\u3400-\u9fff]/.test(line));
          if (lines.length) {
            untranslated.push({ device, feature: key, lines });
            console.warn('Untranslated UI:', key, JSON.stringify(lines));
          }
        }
        if (process.env.CLIP_AUDIT) {
          const found = await page.evaluate(() => {
            const out = [];
            const canvas = document.createElement('canvas').getContext('2d');
            const name = el =>
              el.tagName.toLowerCase() +
              (typeof el.className === 'string' && el.className
                ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                : '');
            const visible = el => {
              const r = el.getBoundingClientRect();
              const cs = getComputedStyle(el);
              return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
            };
            for (const el of document.querySelectorAll('body *')) {
              if (!visible(el) || el.closest('svg,canvas,[aria-hidden=true]')) continue;
              const cs = getComputedStyle(el);
              const text = String(el.innerText || el.value || '')
                .trim()
                .replace(/\s+/g, ' ')
                .slice(0, 60);
              if (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),select')) {
                const value =
                  el.tagName === 'SELECT' ? el.selectedOptions[0]?.text || '' : el.value || el.placeholder;
                canvas.font = cs.font;
                const room =
                  el.clientWidth -
                  parseFloat(cs.paddingLeft) -
                  parseFloat(cs.paddingRight) -
                  (el.tagName === 'SELECT' ? 4 : 0);
                const need = canvas.measureText(value).width;
                if (value && need > room + 1)
                  out.push({
                    kind: 'field',
                    el: name(el),
                    text: value.slice(0, 60),
                    need: Math.round(need),
                    room: Math.round(room),
                  });
                continue;
              }
              const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
              if (!own) continue;
              const clipX = cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis';
              if (clipX && el.scrollWidth > el.clientWidth + 1)
                out.push({ kind: 'clip-x', el: name(el), text, over: el.scrollWidth - el.clientWidth });
              if (
                cs.overflowY !== 'visible' &&
                el.scrollHeight > el.clientHeight + 2 &&
                !/auto|scroll/.test(cs.overflowY)
              )
                out.push({
                  kind: 'clip-y',
                  el: name(el),
                  text,
                  over: el.scrollHeight - el.clientHeight,
                  clamp: cs.webkitLineClamp,
                });
              const r = el.getBoundingClientRect();
              let a = el.parentElement;
              while (a && a !== document.body) {
                const acs = getComputedStyle(a);
                if (
                  acs.overflowX !== 'visible' ||
                  acs.borderTopWidth !== '0px' ||
                  acs.backgroundColor !== 'rgba(0, 0, 0, 0)'
                ) {
                  const ar = a.getBoundingClientRect();
                  if (r.right > ar.right + 2 || r.left < ar.left - 2)
                    out.push({
                      kind: 'escape',
                      el: name(el),
                      box: name(a),
                      text,
                      over: Math.round(Math.max(r.right - ar.right, ar.left - r.left)),
                    });
                  break;
                }
                a = a.parentElement;
              }
              if (r.right > innerWidth + 1) out.push({ kind: 'viewport', el: name(el), text });
            }
            return out;
          });
          if (found.length) clips.push({ lang, device, feature: key, found });
        }
      }
      async function shot(key) {
        await audit(key);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        assert.equal(overflow, false, `${lang}/${device}/${key} overflow`);
        const filename = `${lang === 'en' ? 'en' : 'zh'}-${device}-${key}.webp`;
        await sharp(
          await page.screenshot({
            animations: 'disabled',
            fullPage:
              key === 'profile-book-rule' || (key.startsWith('analysis-') && key !== 'analysis-filters'),
          }),
        )
          .webp({ quality: 90 })
          .toFile(resolve(output, filename));
        captures.push({ file: filename, language: lang, device, width, height, feature: key });
        console.log(filename);
      }
      async function portraitSection(zh, english) {
        const label = lang === 'en' ? english : zh;
        const nav = page.getByRole('navigation', { name: t('个人画像栏目') });
        if (await nav.isVisible()) await nav.getByRole('button', { name: label, exact: true }).click();
        else {
          await page.getByRole('button', { name: new RegExp('^' + t('画像栏目')) }).click();
          await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
        }
      }
      if (process.env.CARD_AUDIT_ONLY) {
        await navigate('小熊对话');
        await page.getByRole('button', { name: t('打开对话历史和报告'), exact: true }).click();
        await page
          .getByText(lang === 'en' ? 'Demo: server allocation' : '演示：服务器分摊', { exact: true })
          .click();
        await settle();
        const card = page.getByRole('region', { name: t('费用分摊'), exact: true });
        assert.equal(await card.count(), 1);
        await card.getByText(t('查看卡片详情'), { exact: true }).click();
        assert.equal(await card.locator('details').getAttribute('open'), '');
        assert.match(await card.innerText(), /17\.55/);
        assert.equal(
          (await page.locator('.finance-narrative').allInnerTexts())
            .join('')
            .includes('Historical tool evidence'),
          false,
        );
        await card.scrollIntoViewIfNeeded();
        if (await card.getByRole('button', { name: t('确认保存'), exact: true }).count()) {
          await shot('card-pending');
          await card.getByRole('button', { name: t('确认保存'), exact: true }).click();
          await settle();
        }
        assert.ok((await card.innerText()).includes(t('已保存')));
        assert.equal(await card.locator('details').getAttribute('open'), '');
        await shot('card-confirmed');
        await page.reload();
        await settle();
        await navigate('小熊对话');
        await page.getByRole('button', { name: t('打开对话历史和报告'), exact: true }).click();
        await page
          .getByText(lang === 'en' ? 'Demo: server allocation' : '演示：服务器分摊', { exact: true })
          .click();
        await settle();
        assert.equal(await card.count(), 1);
        await card.scrollIntoViewIfNeeded();
        await card.getByText(t('查看卡片详情'), { exact: true }).click();
        assert.match(await card.innerText(), /17\.55/);
        await shot('card-reopened');
        await context.close();
        continue;
      }
      if (process.env.ANALYSIS_AUDIT_ONLY) {
        await navigate('流水');
        await page.getByRole('button', { name: t('筛选'), exact: true }).click();
        const filters = page.getByRole('dialog', { name: t('筛选') });
        await filters
          .getByRole('checkbox', { name: lang === 'en' ? 'Personal journal' : '我的小账本' })
          .check();
        await filters.getByRole('button', { name: t('完成选择') }).click();
        const serverTitle = lang === 'en' ? 'Three-year server' : '三年服务器';
        await page.getByRole('textbox', { name: t('搜索流水') }).fill(serverTitle);
        await page
          .getByRole('button', { name: t('查看{0}详情').replace('{0}', serverTitle), exact: true })
          .first()
          .click();
        await page.getByRole('button', { name: t('打开原账单') }).waitFor();
        await shot('entry-cost-detail');
        await navigate('收支分析');
        await page.getByRole('region', { name: t('分析图表') }).waitFor();
        await shot('analysis-books');
        await page
          .getByRole('button', {
            name: lang === 'en' ? 'Everyday together' : '一起过日子',
            exact: true,
          })
          .click();
        await shot('analysis-book-choices');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: lang === 'en' ? 'Done' : '完成选择', exact: true })
          .click();
        await page.getByRole('button', { name: new RegExp(t('我的费用')) }).click();
        await settle();
        await page.getByRole('region', { name: t('分析图表') }).waitFor();
        await shot('analysis-personal');
        const values = await page.evaluate(
          async ({ book, month }) => {
            const p = 'from=' + month + '-01&to=' + month + '-28&scope=personal_expense';
            const data = await fetch('/api/books/' + book + '/report?' + p).then(r => r.json());
            return { data };
          },
          { book: fixture.book, month },
        );
        assert.ok(
          values.data.rows.some(
            r => r.title === (lang === 'en' ? 'Three-year server' : '三年服务器') && r.amount < 1700,
          ),
        );
        await page.getByRole('tab', { name: t('明细'), exact: true }).click();
        await page.getByRole('button', { name: t('筛选'), exact: true }).click();
        await page.getByRole('combobox', { name: t('收支类型') }).selectOption('expense', { force: true });
        await page.getByRole('textbox', { name: t('搜索流水') }).fill(lang === 'en' ? 'server' : '服务器');
        await page
          .getByRole('dialog', { name: t('筛选') })
          .getByRole('button', { name: t('完成选择') })
          .click();
        await settle();
        assert.equal(
          await page
            .getByRole('tabpanel')
            .getByRole('button', { name: /查看.*详情|^View /i, includeHidden: true })
            .count(),
          1,
        );
        await shot('analysis-filtered');
        await page.getByRole('tab', { name: lang === 'en' ? 'Overview' : '概览', exact: true }).click();
        await page
          .getByRole('region', { name: t('分析图表') })
          .getByRole('group', { name: t('图例') })
          .getByRole('button', { disabled: false })
          .first()
          .click();
        await settle();
        await shot('analysis-drilldown');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: t('关闭弹窗'), exact: true })
          .click();
        await page.getByRole('button', { name: new RegExp(t('钱包资金流')) }).click();
        await settle();
        await page
          .getByRole('group', { name: t('资金明细') })
          .getByRole('button')
          .first()
          .waitFor();
        assert.equal(await page.getByRole('region', { name: t('收支明细') }).count(), 0);
        assert.equal(await page.getByLabel(t('筛选结果汇总')).count(), 0);
        await shot('analysis-wallets');
        await chooseOption(page, '资金流动类型', t('转账往来'));
        await settle();
        assert.equal(
          await page
            .getByRole('group', { name: t('资金明细') })
            .getByRole('button')
            .count(),
          2,
        );
        await shot('analysis-transfers');
        await page
          .getByRole('group', { name: t('资金明细') })
          .getByRole('button')
          .first()
          .click();
        await shot('analysis-transfer-detail');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: t('关闭弹窗'), exact: true })
          .click();
        await chooseOption(page, '资金钱包', lang === 'en' ? 'Daily wallet' : '微信钱包');
        await settle();
        await shot('analysis-single-wallet');
        await page.getByRole('button', { name: /^Wallet owner:|^钱包归属:/ }).click();
        await page
          .getByRole('dialog')
          .getByRole('button', { name: lang === 'en' ? 'Our household' : '我们的家', exact: true })
          .click();
        await settle();
        await shot('analysis-family-wallets');
        if (device === 'mobile') {
          await page.setViewportSize({ width: 360, height: 800 });
          await shot('analysis-family-360');
        }
        await context.close();
        continue;
      }
      if (process.env.CHAT_AUDIT_ONLY) {
        await navigate('小熊对话');
        assert.equal(await page.locator('.chat-scope').count(), 0);
        await shot('assistant-unified');
        await page.getByRole('button', { name: t('打开对话历史和报告'), exact: true }).click();
        await page
          .getByText(lang === 'en' ? 'Demo: prepare a grocery entry' : '演示：准备一笔买菜记录', {
            exact: true,
          })
          .click();
        await page.getByRole('region', { name: t('记录账单'), exact: true }).waitFor();
        await page
          .getByRole('region', { name: t('记录账单'), exact: true })
          .getByRole('button', { name: t('继续修改'), exact: true })
          .click();
        await page.getByRole('form', { name: t('更新卡片') }).waitFor();
        await shot('assistant-book-editor');
        await page
          .getByRole('form', { name: t('更新卡片') })
          .getByRole('button', { name: new RegExp('^' + t('记入账本')) })
          .click();
        await shot('assistant-book-choices');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: lang === 'en' ? 'Personal journal' : '我的小账本', exact: false })
          .click();
        await page
          .getByRole('form', { name: t('更新卡片') })
          .getByRole('button', { name: t('更新卡片'), exact: true })
          .click();
        await page.getByRole('form', { name: t('更新卡片') }).waitFor({ state: 'hidden' });
        await settle();
        await page
          .getByRole('region', { name: t('记录账单'), exact: true })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('assistant-book-updated');
        await navigate('个人资料');
        await page.getByRole('tab', { name: t('个人画像'), exact: true }).click();
        await portraitSection('场景与规则', 'Habits & rules');
        await settle();
        await page
          .getByRole('button', { name: lang === 'en' ? 'Add rule' : '新增规则', exact: true })
          .click();
        await page
          .getByRole('dialog', { name: lang === 'en' ? 'Set my preference' : '明确我的偏好' })
          .waitFor();
        await page
          .getByRole('dialog')
          .locator('fieldset')
          .last()
          .locator('select')
          .first()
          .selectOption('bookId');
        await page
          .getByRole('dialog', { name: lang === 'en' ? 'Set my preference' : '明确我的偏好' })
          .scrollIntoViewIfNeeded();
        await shot('profile-book-rule');
        await context.close();
        continue;
      }
      if (process.env.FUNDS_AUDIT_ONLY) {
        await navigate('收支分析');
        await page.getByRole('button', { name: t('我的个人钱包'), exact: false }).click();
        await settle();
        await page.getByRole('region', { name: t('钱包资金流动') }).waitFor();
        await page
          .getByRole('group', { name: t('资金明细') })
          .getByRole('button')
          .first()
          .waitFor();
        const data = await page.evaluate(async month => {
          const r = await fetch(
            '/api/assets/report?from=' + month + '-01&to=' + month + '-28&owner=personal',
          );
          return r.json();
        }, month);
        assert.equal(data.funds.summary.transferOut, 14000);
        assert.equal(data.funds.summary.transferIn, 5700);
        assert.equal(data.funds.summary.internalTransfer, 10000);
        assert.equal(data.funds.summary.closingBalance, data.summary.netAssets);
        assert.equal(data.funds.count, 35);
        assert.equal(data.funds.summary.contribution, 50000);
        await page
          .getByRole('region', { name: t('钱包资金流动') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('funds-summary');
        await chooseOption(page, '资金流动类型', t('转账往来'));
        await settle();
        assert.equal(
          await page
            .getByRole('group', { name: t('资金明细') })
            .getByRole('button')
            .count(),
          2,
        );
        await page
          .getByRole('button', { name: new RegExp('^' + t('资金流动类型') + ':') })
          .scrollIntoViewIfNeeded();
        await shot('funds-transfers');
        await page
          .getByRole('group', { name: t('资金明细') })
          .getByRole('button')
          .first()
          .click();
        await shot('funds-detail');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: t('关闭弹窗'), exact: true })
          .click();
        const chooseSort = async (scope, value) => {
          await scope.getByRole('combobox', { name: t('明细排序') }).selectOption(value, { force: true });
          await settle();
        };
        await chooseOption(page, '资金流动类型', t('全部流水'));
        await chooseOption(
          page.getByRole('region', { name: t('钱包资金流动') }),
          '明细排序',
          t('金额') + t(' · 从高到低'),
        );
        await page
          .getByRole('region', { name: t('钱包资金流动') })
          .getByRole('button', { name: new RegExp('^' + t('明细排序') + ':') })
          .scrollIntoViewIfNeeded();
        await shot('funds-sorted');
        await page.getByRole('region', { name: t('收支明细') }).scrollIntoViewIfNeeded();
        await chooseSort(page.getByRole('region', { name: t('收支明细') }), 'amount_desc');
        await page
          .getByRole('region', { name: t('收支明细') })
          .getByRole('combobox', { name: t('明细排序') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('records-sorted');
        await page
          .getByRole('figure')
          .getByRole('group', { name: t('图例') })
          .getByRole('button', { disabled: false })
          .first()
          .click();
        await settle();
        await chooseSort(page.getByRole('dialog'), 'amount_asc');
        await shot('chart-sorted');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: t('关闭弹窗'), exact: true })
          .click();
        await navigate('活动账');
        await page.getByRole('button', { name: /周末山海之旅|Coast & hills weekend/ }).click();
        await chooseSort(page.getByRole('region', { name: t('活动明细') }), 'amount_desc');
        await page
          .getByRole('region', { name: t('活动明细') })
          .getByRole('combobox', { name: t('明细排序') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('activity-sorted');
        await navigate('记一笔');
        await page.getByRole('button', { name: t('家庭往来'), exact: true }).click();
        await settle();
        await page.getByRole('region', { name: t('家庭资金往来'), exact: true }).waitFor();
        await chooseOption(
          page.getByRole('region', { name: t('家庭资金往来'), exact: true }),
          '明细排序',
          t('金额') + t(' · 从高到低'),
        );
        await page
          .getByRole('region', { name: t('家庭资金往来'), exact: true })
          .getByRole('button', { name: new RegExp('^' + t('明细排序') + ':') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('family-sorted');
        await page.getByRole('button', { name: t('搜索整个账本系统'), exact: true }).click();
        await settle();
        await chooseOption(page, '搜索结果排序', t('金额 · 从高到低'));
        await settle();
        await shot('search-sorted');
        await page
          .getByRole('dialog')
          .getByRole('button', { name: t('关闭弹窗'), exact: true })
          .click();
        await navigate('资金资产');
        await page.getByRole('region', { name: t('钱包资金流动') }).waitFor();
        await page
          .getByRole('region', { name: t('钱包资金流动') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('asset-funds');
        await context.close();
        continue;
      }
      if (process.env.HELP_FIGURES_ONLY) {
        await navigate('记一笔');
        await page.getByRole('button', { name: t('手动填写'), exact: true }).click();
        await page
          .getByRole('form', { name: t('手动记账') })
          .getByRole('button', { name: t('支出'), exact: true })
          .click();
        await page.getByRole('group', { name: t('录入方式') }).scrollIntoViewIfNeeded();
        await page
          .getByRole('group', { name: t('录入方式') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('manual');
        await page.getByRole('button', { name: t('退款'), exact: true }).click();
        await page.locator('.refund-picker').scrollIntoViewIfNeeded();
        await shot('refund');
        await page.getByRole('button', { name: t('交给小熊'), exact: true }).click();
        await page.getByRole('button', { name: t('微信／支付宝账单'), exact: true }).click();
        await page
          .getByRole('group', { name: t('录入方式') })
          .evaluate(el => el.scrollIntoView({ block: 'start' }));
        await shot('import');
        await navigate('小熊对话');
        await page
          .getByRole('textbox', { name: t('给财务助手发送消息') })
          .fill(
            lang === 'en'
              ? 'Please reconcile my September payment statements with my recorded transactions. Check references, neighboring order and repeat purchases before suggesting missing entries.'
              : '请核对我九月的支付流水与已记账记录，结合订单号、相邻顺序和重复购买，找出可能漏记的交易。',
          );
        await shot('reconcile');
        await context.close();
        continue;
      }
      if (process.env.HELP_AUDIT_ONLY) {
        await navigate('使用说明');
        await shot('help');
        assert.equal(
          await page
            .getByRole('article')
            .locator('header')
            .evaluate(el => getComputedStyle(el).display),
          'block',
        );
        assert.ok(
          await page
            .getByRole('article')
            .locator('header')
            .evaluate(el => el.getBoundingClientRect().height >= el.scrollHeight - 2),
          'Chapter header must contain its text',
        );
        const input = page.getByRole('searchbox', {
          name: lang === 'en' ? 'Search the manual' : t('搜索使用说明'),
        });
        await input.fill(lang === 'en' ? 'refund' : '退款');
        await page
          .getByRole('button', { name: new RegExp(t('阅读本章')) })
          .first()
          .waitFor();
        await settle();
        assert.ok(
          await page
            .getByRole('button', { name: new RegExp(t('阅读本章')) })
            .locator('mark')
            .count(),
        );
        await shot('help-search');
        await page
          .getByRole('button', { name: new RegExp(t('阅读本章')) })
          .first()
          .click();
        await page.getByRole('article').waitFor();
        assert.ok(await page.getByRole('article').locator('mark').count());
        await page.getByRole('article').locator('section').first().scrollIntoViewIfNeeded();
        await shot('help-steps');
        await page.getByRole('figure').first().scrollIntoViewIfNeeded();
        await page.waitForFunction(() =>
          [...document.querySelectorAll('article figure img')].every(i => i.complete && i.naturalWidth > 0),
        );
        await shot('help-article');
        const firstFigure = page.getByRole('figure').first();
        await firstFigure
          .getByRole('button', {
            name:
              device === 'mobile' ? (lang === 'en' ? 'Desktop' : '电脑') : lang === 'en' ? 'Mobile' : '手机',
            exact: true,
          })
          .click();
        await settle();
        assert.ok(
          (await firstFigure.locator('img').getAttribute('src')).includes(
            device === 'mobile' ? '-desktop-' : '-mobile-',
          ),
        );
        await page
          .getByRole('button', {
            name: lang === 'en' ? 'Open Manual entry, then Refund' : '打开手动记账，选择退款',
            exact: true,
          })
          .click();
        await page.getByRole('form', { name: t('手动记账') }).waitFor();
        assert.equal(
          await page.getByRole('button', { name: t('手动填写'), exact: true }).getAttribute('aria-pressed'),
          'true',
        );
        await navigate('使用说明');
        await page
          .getByRole('article')
          .locator('header')
          .getByRole('button', { name: t('询问助手') })
          .click();
        await page.getByRole('textbox', { name: t('给财务助手发送消息') }).waitFor();
        assert.match(
          await page.getByRole('textbox', { name: t('给财务助手发送消息') }).inputValue(),
          lang === 'en' ? /help chapter/ : /使用说明/,
        );
        assert.ok(
          !(await page.getByRole('main').innerText()).includes(
            t('请上传需要核对的支付账单截图，然后发送消息。'),
          ),
        );
        await navigate('使用说明');
        await page
          .getByRole('navigation', { name: lang === 'en' ? 'Manual chapters' : '说明章节' })
          .getByRole('button')
          .filter({ hasText: lang === 'en' ? 'Personal profile and corrections' : '个人画像与学习纠正' })
          .click();
        await page
          .getByRole('button', {
            name: lang === 'en' ? 'Open Personal profile' : '打开个人画像',
            exact: true,
          })
          .click();
        await page.getByRole('heading', { name: t('个人画像'), exact: true }).waitFor();
        await navigate('使用说明');
        await page
          .getByRole('navigation', { name: lang === 'en' ? 'Manual chapters' : '说明章节' })
          .getByRole('button')
          .filter({ hasText: lang === 'en' ? 'Wallets, repayments' : '钱包、还款' })
          .click();
        await page
          .getByRole('navigation', { name: t('本章内容') })
          .getByRole('link')
          .nth(1)
          .click();
        await shot('help-wallets');
        assert.equal(
          await page
            .getByRole('complementary', { name: t('示例') })
            .first()
            .evaluate(el => getComputedStyle(el).position),
          'static',
        );
        assert.ok(
          await page
            .getByRole('complementary', { name: t('示例') })
            .first()
            .evaluate(el => el.clientWidth > el.parentElement.clientWidth * 0.9),
          'Example should fill the reading column',
        );
        await context.close();
        continue;
      }
      for (const [name, key] of [
        ['我的账本', 'overview'],
        ['流水', 'entries'],
        ['收支分析', 'analysis'],
        ['资金资产', 'assets'],
        ['活动账', 'activities'],
        ['每月预算', 'budgets'],
        ['账本管理', 'books'],
        ['用户管理', 'users'],
        ['家庭管理', 'family'],
        ['账本设置', 'categories'],
        ['使用说明', 'help'],
      ]) {
        await navigate(name);
        if (key === 'family') {
          const overview = page.getByRole('region', { name: t('家庭总览') });
          for (const label of ['上月', '近 3 月', '本月']) {
            const response = page.waitForResponse(r => r.url().includes('/family-finance/overview?'));
            await overview.getByRole('button', { name: t(label), exact: true }).click();
            const url = new URL((await response).url());
            const start = new Date(month + '-01T00:00:00Z');
            start.setUTCMonth(start.getUTCMonth() - (label === '上月' ? 1 : label === '近 3 月' ? 2 : 0));
            const end = new Date(month + '-01T00:00:00Z');
            end.setUTCMonth(end.getUTCMonth() + (label === '上月' ? 0 : 1), 0);
            assert.equal(url.searchParams.get('from'), start.toISOString().slice(0, 10));
            assert.equal(url.searchParams.get('to'), end.toISOString().slice(0, 10));
            await overview.getByText(t('本期结余'), { exact: true }).waitFor();
          }
        }
        await shot(key);
        if (key === 'overview') {
          const tasks = page.getByRole('region', { name: t('家庭待办') });
          assert.equal(await tasks.getByRole('button', { name: t('收款'), exact: true }).count(), 2);
          assert.equal(await tasks.getByRole('button', { name: t('查看并认领'), exact: true }).count(), 1);
          assert.equal(
            await tasks.getByRole('link', { name: t('查看全部') }).getAttribute('href'),
            '/family',
          );
          await tasks.evaluate(el => el.scrollIntoView({ block: 'start' }));
          await shot('family-inbox');
        }
        if (key === 'family') {
          const tasks = page.getByRole('region', { name: t('家庭待办') });
          const claims = tasks.getByRole('button', { name: t('查看并认领'), exact: true });
          assert.equal(await claims.count(), 2);
          await claims.first().click();
          const detail = page.getByRole('dialog', { name: t('账单认领') });
          await detail.getByRole('button', { name: t('确认认领') }).waitFor();
          await shot('family-claim');
          await detail.getByRole('button', { name: t('关闭弹窗') }).click();
          await page.getByRole('button', { name: t('移出'), exact: true }).click();
          const confirm = page.getByRole('dialog', { name: t('移出家庭') });
          await confirm.getByRole('button', { name: t('取消'), exact: true }).click();
          await page.getByRole('button', { name: t('权限与设置'), exact: true }).click();
          await page.getByText(t('为家庭成员设置账本权限'), { exact: true }).click();
          await page.getByRole('button', { name: t('保存账本权限'), exact: true }).click();
          await page
            .getByRole('dialog', { name: t('保存账本权限') })
            .getByRole('button', { name: t('取消'), exact: true })
            .click();
        }
        if (key === 'categories') {
          await page
            .getByRole('button', { name: new RegExp('^' + t('删除分类 {0}').replace('{0}', '')) })
            .first()
            .click();
          await page
            .getByRole('dialog', { name: t('删除分类') })
            .getByRole('button', { name: t('取消'), exact: true })
            .click();

          await page.getByRole('tab', { name: t('AI 配置') }).click();
          await page.getByRole('button', { name: new RegExp(t('账单识别模型')) }).click();
          await shot('settings-model');
          await page
            .getByRole('dialog')
            .getByRole('button', { name: t('关闭'), exact: true })
            .click();
          await page.getByRole('tab', { name: t('任务队列') }).click();
          await page
            .getByRole('tabpanel')
            .getByRole('button', { name: new RegExp(t('同时处理的任务数')) })
            .click();
          await page
            .getByRole('dialog')
            .getByRole('spinbutton', { name: t('同时处理的任务数') })
            .waitFor();
          await shot('settings-queue');
          await page
            .getByRole('dialog')
            .getByRole('button', { name: t('关闭'), exact: true })
            .click();
        }
        if (key === 'users') {
          await page.getByRole('button', { name: /sam.demo/ }).click();
          const userEditor = page.getByRole('dialog', { name: t('管理用户') });
          await userEditor.getByLabel(t('重设密码（留空保持原密码）')).fill('test-password');
          await userEditor.getByRole('button', { name: t('保存用户') }).click();
          await page
            .getByRole('dialog', { name: t('确认'), exact: true })
            .getByRole('button', { name: t('取消') })
            .click();
          await userEditor.getByRole('button', { name: t('关闭弹窗') }).click();
        }
        if (key === 'entries') {
          const records = page.getByRole('region', { name: t('收支明细') });
          const lastMonth = new Date(month + '-01T00:00:00Z');
          lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
          const changedRange = page.waitForRequest(req => {
            const url = new URL(req.url());
            return (
              url.pathname.endsWith('/report') &&
              url.searchParams.get('from') === lastMonth.toISOString().slice(0, 10)
            );
          });
          await records.getByRole('button', { name: t('上月'), exact: true }).click();
          await changedRange;
          await records.getByRole('button', { name: t('本月'), exact: true }).click();
          await records.getByRole('button', { name: t('更多'), exact: true }).click();
          const more = page.getByRole('dialog', { name: t('更多') });
          await more.getByRole('button', { name: t('智能核对账单') }).waitFor();
          await shot('entries-more');
          await more.getByRole('button', { name: t('批量整理'), exact: true }).click();
          await records.getByRole('checkbox', { name: t('选择本页'), exact: true }).check();
          const bar = records.getByRole('button', { name: t('退出多选'), exact: true });
          assert.ok(await bar.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
          await bar.click();
          await records.getByRole('button', { name: t('筛选'), exact: true }).click();
          const filters = page.getByRole('dialog', { name: t('筛选') });
          await filters
            .getByRole('textbox', {
              name: t('最低金额（元）').replace('CNY', 'USD'),
            })
            .fill('10.01');
          await shot('entries-filters');
          const request = page.waitForRequest(
            r =>
              new URL(r.url()).pathname.endsWith('/report') &&
              new URL(r.url()).searchParams.get('min') === '1001',
          );
          await filters.getByRole('button', { name: t('完成选择') }).click();
          await request;
          await records.getByRole('button', { name: /10\.01/ }).click();
          const title = lang === 'en' ? 'Breakfast & coffee' : '早餐与咖啡';
          await records
            .getByRole('button', { name: t('查看{0}详情').replace('{0}', title), exact: true })
            .first()
            .click();
          const detail = page.getByRole('dialog', { name: t('这笔小记录') });
          await detail.getByRole('button', { name: t('删除记录') }).waitFor();
          await shot('entry-detail');
          await detail.getByRole('button', { name: t('删除记录') }).click();
          await page
            .getByRole('dialog', { name: t('删除记录') })
            .getByRole('button', { name: t('取消') })
            .click();
          await detail.getByRole('tab', { name: t('讨论') }).click();
          const message =
            lang === 'en' ? 'The breakfast receipt matches the amount.' : '早餐小票的金额核对过了。';
          if (!(await detail.getByText(message, { exact: true }).count())) {
            await detail.getByRole('textbox', { name: t('留言给参与成员') }).fill(message);
            await detail.getByRole('button', { name: t('发送留言') }).click();
            await detail.getByText(message, { exact: true }).waitFor();
          }
          await shot('entry-discussion');
          await detail.getByRole('button', { name: t('关闭弹窗') }).click();
        }
        if (key === 'analysis') {
          await page.getByRole('button', { name: t('筛选'), exact: true }).click();
          const filters = page.getByRole('dialog', { name: t('筛选') });
          await filters.getByRole('combobox', { name: t('收支类型') }).selectOption('expense');
          await shot('analysis-filters');
          await filters.getByRole('button', { name: t('完成选择') }).click();
          await page.getByRole('button', { name: t('移除筛选：{0}').replace('{0}', t('消费支出')) }).click();
          await settle();
          const charts = page.getByRole('region', { name: t('分析图表') });
          await charts.evaluate(el => el.scrollIntoView({ block: 'start' }));
          await shot('charts');
          const explore = charts.getByRole('button', { name: t('查看数据与支出模拟'), exact: true }).first();
          await explore.click();
          const scenario = charts.getByRole('region', { name: t('支出模拟') });
          await scenario.getByRole('slider').fill('25');
          await scenario.scrollIntoViewIfNeeded();
          assert.ok((await scenario.innerText()).includes('25%'));
          await shot('scenario');
          await charts
            .getByRole('button', { name: t('收起交互面板'), exact: true })
            .first()
            .click();
          const daily = charts.getByRole('figure', {
            name: lang === 'en' ? 'Daily net expenses' : '每日净支出',
          });
          const byDate = daily.getByRole('button', { name: t('按日期') });
          await byDate.click();
          const dates = await daily
            .getByRole('group', { name: t('图例') })
            .getByRole('button')
            .allTextContents();
          assert.ok(dates.length > 0);
          assert.deepEqual(dates, [...dates].sort());
          await byDate.evaluate(el => el.scrollIntoView({ block: 'center' }));
          await shot('chart-dates');
          await page.getByRole('button', { name: t('范围与口径'), exact: true }).click();
          const [result] = await Promise.all([
            page.waitForResponse(
              r => r.url().includes('/report?') && new URL(r.url()).searchParams.get('basis') === 'cashflow',
            ),
            page
              .getByRole('dialog', { name: t('范围与口径') })
              .getByRole('button', { name: t('按付款日'), exact: true })
              .click(),
          ]);
          assert.equal(result.status(), 200);
          await page.getByRole('button', { name: t('统计口径说明') }).click();
          await shot('basis');
          await page
            .getByRole('dialog', { name: t('统计口径说明') })
            .getByRole('button', { name: t('关闭'), exact: true })
            .click();
          await page
            .getByRole('dialog', { name: t('范围与口径') })
            .getByRole('button', { name: t('完成选择'), exact: true })
            .click();
        }
        if (key === 'assets') {
          await chooseOption(
            page,
            '资产归属',
            (lang === 'en' ? 'Our household' : '我们的家') + ' · ' + t('家庭资产'),
          );
          const householdWallet = lang === 'en' ? 'Household wallet' : '家庭共同钱包';
          await page
            .getByRole('button', { name: new RegExp(householdWallet) })
            .first()
            .click();
          await page
            .getByRole('dialog', { name: householdWallet, exact: true })
            .getByRole('button', { name: t('关闭弹窗') })
            .click();
          await chooseOption(page, '资产归属', t('我的资产'));
          await page.getByRole('region', { name: t('我的资产'), exact: true }).waitFor();
          const walletName = lang === 'en' ? 'Daily wallet' : '微信钱包';
          await page
            .getByRole('button', { name: new RegExp(walletName) })
            .first()
            .click();
          const wallet = page.getByRole('dialog', { name: walletName, exact: true });
          await wallet.getByRole('heading', { name: t('资金明细') }).waitFor();
          await wallet.getByRole('heading', { name: t('账本流水') }).waitFor();
          await shot('wallet-detail');
          await wallet.getByText(t('家庭缴款'), { exact: true }).first().waitFor();
          await wallet.getByRole('heading', { name: t('账本流水') }).scrollIntoViewIfNeeded();
          await shot('wallet-entries');
          await wallet.getByRole('button', { name: t('归档账户'), exact: true }).click();
          await page
            .getByRole('dialog', { name: t('归档账户'), exact: true })
            .getByRole('button', { name: t('取消'), exact: true })
            .click();
          await wallet.getByRole('button', { name: t('核对余额'), exact: true }).click();
          await page.getByLabel(t('调整原因')).fill('test');
          await page.getByRole('button', { name: t('确认校准余额'), exact: true }).click();
          const confirmation = page.getByRole('dialog', { name: t('确认校准余额'), exact: true });
          await confirmation.getByRole('button', { name: t('取消'), exact: true }).click();
          await page
            .getByRole('dialog', { name: t('核对实际余额') })
            .getByRole('button', { name: t('关闭弹窗') })
            .click();

          await page
            .getByRole('heading', { name: t('资产与收支分析'), exact: true })
            .evaluate(el => el.scrollIntoView({ block: 'start' }));
          await page
            .getByRole('figure', { name: t('钱包余额分布') })
            .getByText(new RegExp(t('账户余额')))
            .waitFor();
          await shot('account-statistics');
        }
        if (key === 'budgets') {
          await page
            .getByRole('button')
            .filter({ has: page.getByRole('progressbar') })
            .first()
            .click();
          await page.getByRole('button', { name: t('修改预算'), exact: true }).click();
          await page.getByRole('button', { name: t('删除预算'), exact: true }).click();
          await page
            .getByRole('dialog', { name: t('删除预算') })
            .getByRole('button', { name: t('取消'), exact: true })
            .click();
          await page.getByRole('button', { name: t('保存预算') }).waitFor();
        }
        if (key === 'activities') {
          await page.getByRole('button', { name: /周末山海之旅|Coast & hills weekend/ }).click();
          await shot('activity-detail');
          await page
            .getByRole('heading', { name: t('按分类'), exact: true })
            .evaluate(el => el.scrollIntoView({ block: 'start' }));
          await shot('activity-breakdowns');
          await page.getByRole('button', { name: t('归档此活动') }).click();
          await page
            .getByRole('dialog')
            .getByRole('button', { name: t('取消'), exact: true })
            .click();
          await page.getByRole('button', { name: t('返回活动列表') }).click();
          await page
            .getByRole('heading', { name: t('活动账'), exact: true })
            .first()
            .waitFor();
        }
      }
      await navigate('计划与分摊');
      await page.getByRole('tab', { name: t('周期收支'), exact: true }).click();
      await shot('plans');
      await page.getByRole('button', { name: /iCloud 200GB/ }).click();
      await page
        .getByRole('dialog', { name: t('管理周期账单') })
        .getByRole('button', { name: t('关闭弹窗') })
        .click();
      for (const [label, key] of [
        ['分期与还款', 'installments'],
        ['费用分摊', 'allocations'],
        ['模板', 'plan-templates'],
      ]) {
        await page
          .getByRole('tablist', { name: t('计划与分摊'), exact: true })
          .getByRole('tab', { name: t(label), exact: true })
          .click();
        await settle();
        if (key === 'installments') {
          const progress = page.getByRole('progressbar', { name: t('已还期数') });
          assert.equal(await progress.getAttribute('max'), '3');
          assert.equal(await progress.getAttribute('value'), '0');
          await page.getByRole('button', { name: t('登记还款'), exact: true }).click();
          await page
            .getByRole('dialog', { name: t('登记实际还款'), exact: true })
            .getByRole('button', { name: t('关闭弹窗'), exact: true })
            .click();
        }
        if (key === 'plan-templates')
          await page
            .getByRole('button', { name: new RegExp(t('使用预设')) })
            .first()
            .waitFor();
        await shot(key);
      }
      await page.getByRole('tab', { name: t('费用分摊'), exact: true }).click();
      await page.getByRole('tab', { name: t('费用归属与分担'), exact: true }).click();
      await page.getByText(lang === 'en' ? 'Home internet' : '家庭网络', { exact: true }).waitFor();
      await shot('cost-plans');
      await navigate('个人资料');
      const accountRow = page.getByRole('button', { name: new RegExp(t('我在账本里的样子')) });
      await accountRow.getByText('alex.demo', { exact: true }).waitFor();
      await shot('profile');
      await accountRow.click();
      await page
        .getByRole('dialog')
        .getByRole('textbox', { name: t('显示名称') })
        .waitFor();
      const fieldSpacing = await page.getByRole('dialog').evaluate(dialog => {
        const [account, name] = Array.from(dialog.querySelectorAll('label[for]')).map(label => ({
          label: label.getBoundingClientRect(),
          input: label.control.getBoundingClientRect(),
        }));
        return [
          account.input.top - account.label.bottom,
          name.label.top - account.input.bottom,
          name.input.top - name.label.bottom,
        ].map(Math.round);
      });
      assert.deepEqual(fieldSpacing, [6, 16, 6]);
      await shot('profile-edit');
      await page
        .getByRole('dialog')
        .getByRole('button', { name: t('关闭'), exact: true })
        .click();
      await page.getByRole('tab', { name: t('外观主题'), exact: true }).click();
      const themeOptions = page.getByRole('group', { name: t('外观主题') });
      await themeOptions.getByRole('button', { name: t('极简清爽') }).click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'minimal');
      await shot('profile-theme');
      await themeOptions.getByRole('button', { name: t('小熊陪伴') }).click();
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'bear');
      await page
        .getByRole('button', { name: new RegExp('^' + t('后台任务')) })
        .first()
        .click();
      await shot('jobs');
      await page
        .getByRole('dialog', { name: t('后台任务') })
        .getByRole('button', { name: t('关闭弹窗') })
        .click();
      await page.getByRole('tab', { name: t('个人画像'), exact: true }).click();
      await page.getByRole('heading', { name: t('个人画像'), exact: true }).waitFor();
      const statusFilter = page.getByRole('button', {
        name: new RegExp(lang === 'en' ? '^Habit status:' : '^习惯状态:'),
      });
      await statusFilter.waitFor();
      const searchBox = await page
        .getByRole('textbox', { name: lang === 'en' ? 'Search profile' : '搜索画像' })
        .boundingBox();
      const statusBox = await statusFilter.boundingBox();
      assert.ok(searchBox.y < statusBox.y + statusBox.height && statusBox.y < searchBox.y + searchBox.height);
      await shot('memory');
      await portraitSection('商品与服务', 'Products & services');
      const product = page.getByRole('button', {
        name: new RegExp(lang === 'en' ? 'Fresh milk 1L' : '鲜牛奶 1L'),
      });
      await product.waitFor();
      await shot('memory-products');
      await product.click();
      const memoryEditor = page.getByRole('dialog', { name: t('编辑记忆') });
      await memoryEditor.getByRole('textbox', { name: t('名称'), exact: true }).waitFor();
      await shot('memory-detail');
      for (const summary of await memoryEditor.locator('summary').all()) await summary.click();
      await audit('memory-detail-expanded');
      await memoryEditor.getByRole('button', { name: t('关闭'), exact: true }).click();
      await portraitSection('学习记录', 'History');
      await shot('memory-history');
      await portraitSection('学习与隐私', 'Learning & privacy');
      await page.getByText(t('记忆模型配置与运行统计（管理员）'), { exact: true }).click();
      await audit('memory-settings');
      await navigate('记一笔');
      await page.getByRole('button', { name: t('继续识别 / 添加图片'), exact: true }).click();
      const uploadLabel = page.getByText(t('添加订单 / 流水图片'), { exact: true });
      const importButton = page.getByRole('button', { name: t('微信／支付宝账单'), exact: true });
      const [uploadBox, importBox] = await Promise.all([
        uploadLabel.boundingBox(),
        importButton.boundingBox(),
      ]);
      assert.ok(
        uploadBox &&
          importBox &&
          Math.max(uploadBox.y, importBox.y) <
            Math.min(uploadBox.y + uploadBox.height, importBox.y + importBox.height),
        'Upload and import controls must share a row',
      );
      await shot('intake');
      const draftsRegion = page.getByRole('region', { name: t('核对草稿') });
      await draftsRegion.scrollIntoViewIfNeeded();
      await draftsRegion.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await shot('draft');
      await draftsRegion
        .getByText(lang === 'en' ? 'Milk & vegetables' : '牛奶与蔬菜', { exact: true })
        .first()
        .click();
      const draftDialog = page.getByRole('dialog');
      await draftDialog.getByText(t('小熊填'), { exact: true }).first().waitFor();
      await shot('draft-edit');
      await shot('draft-selected');
      const itemsToggle = draftDialog.getByRole('button', { name: t('展开编辑明细'), exact: true });
      if (await itemsToggle.count()) await itemsToggle.click();
      const itemsEditor = draftDialog.getByRole('group', { name: t('商品与优惠费用'), exact: true }).first();
      await itemsEditor.scrollIntoViewIfNeeded();
      await itemsEditor.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await shot('line-items');
      const draftAmount = draftDialog.getByPlaceholder(t('请补充金额'));
      const originalAmount = await draftAmount.inputValue();
      assert.ok(originalAmount);
      await draftDialog.getByRole('button', { name: t('取消'), exact: true }).click();
      await draftsRegion.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await shot('draft-missing');
      assert.equal(
        await draftsRegion
          .getByRole('button', { name: t('记入'), exact: true })
          .first()
          .isEnabled(),
        true,
      );
      await page.getByRole('button', { name: t('手动填写'), exact: true }).click();
      await page
        .getByRole('group', { name: t('录入方式') })
        .evaluate(el => el.scrollIntoView({ block: 'start' }));
      assert.equal(await page.getByRole('button', { name: t('微信／支付宝账单'), exact: true }).count(), 0);
      await shot('manual');
      const manualForm = page.getByRole('form', { name: t('手动记账') });
      await manualForm.getByRole('button', { name: t('精简记账'), exact: true }).click();
      assert.equal(await manualForm.getByRole('textbox', { name: t('账目标题'), exact: true }).count(), 0);
      await shot('quick-entry');
      await manualForm.getByRole('button', { name: t('完整填写'), exact: true }).click();
      await manualForm.getByRole('button', { name: t('金额计算器'), exact: true }).click();
      const pad = page.getByRole('dialog', { name: t('金额计算器') });
      for (const key of ['3', '×', '8', '+', '5', '.', '5'])
        await pad.getByRole('button', { name: key, exact: true }).click();
      await pad.getByRole('button', { name: t('使用计算结果') }).click();
      assert.equal(await manualForm.getByPlaceholder('0.00', { exact: true }).first().inputValue(), '29.50');
      await manualForm
        .getByRole('button', { name: new RegExp('^' + t('全部 {0} 类').replace('{0}', '\\d+') + '$') })
        .click();
      const categorySheet = page.getByRole('dialog', { name: t('记在哪一类？') });
      await categorySheet.getByRole('textbox').fill(lang === 'en' ? 'tra' : '交');
      await shot('manual-categories');
      await categorySheet.getByRole('button', { name: t('关闭弹窗'), exact: true }).click();
      for (const extra of ['商家与平台', '商品与优惠费用', '备注'])
        await manualForm.getByRole('button', { name: new RegExp('^' + t(extra)) }).click();
      await manualForm
        .getByRole('region', { name: t('商家与平台') })
        .evaluate(el => el.scrollIntoView({ block: 'start' }));
      await shot('manual-extras');
      await page.evaluate(() => window.scrollTo(0, 0));
      await manualForm
        .getByRole('textbox', { name: t('金额（元）').replace('CNY', 'USD'), exact: true })
        .fill('1.23');
      await manualForm.getByRole('button', { name: t('保存并再记'), exact: true }).click();
      await page.getByRole('button', { name: t('撤销'), exact: true }).click();
      const undoResponse = page.waitForResponse(
        r => r.request().method() === 'DELETE' && r.url().includes('/transactions'),
      );
      await page
        .getByRole('dialog')
        .getByRole('button', { name: t('确认'), exact: true })
        .click();
      assert.equal((await undoResponse).ok(), true);
      await navigate('记一笔');
      await page.getByRole('button', { name: t('家庭往来'), exact: true }).click();
      const familySearch = page.getByRole('textbox', { name: t('搜索往来') });
      const status = page.getByRole('button', { name: new RegExp('^' + t('往来状态') + ':') });
      const sort = page.getByRole('button', { name: new RegExp('^' + t('明细排序') + ':') });
      if (device === 'desktop') {
        const boxes = await Promise.all([familySearch, status, sort].map(control => control.boundingBox()));
        assert.ok(
          boxes.every(box => Math.abs(box.y - boxes[0].y) < 5),
          'Family toolbar controls must share a row',
        );
      }
      await chooseOption(page, '往来状态', t('全部状态'));
      await shot('family-entry');
      const movementRow = page.locator('button[class*="TransactionList_row"]').first();
      await movementRow.click();
      const movementDetail = page.getByRole('dialog', { name: t('这笔家庭往来') });
      await movementDetail.getByRole('button', { name: t('修改私人记录') }).waitFor();
      const movementAmount = movementDetail.locator(
        '[class*="LedgerEntryDetail_hero"] [class*="ui_money__"]',
      );
      assert.ok(
        await movementAmount.evaluate(el => el.getBoundingClientRect().right <= innerWidth),
        'Family movement amount clipped',
      );
      await shot('family-movement-detail');
      await movementDetail.getByRole('button', { name: t('展示账本'), exact: true }).click();
      const displayBook = page.getByRole('dialog', { name: t('调整我的展示账本') });
      await displayBook.getByRole('button', { name: t('保存展示位置') }).waitFor();
      await page.keyboard.press('Escape');
      await movementDetail.getByRole('button', { name: t('修改私人记录') }).waitFor();
      await page.keyboard.press('Escape');
      await movementDetail.waitFor({ state: 'hidden' });
      await movementRow.waitFor();
      const incoming = (lang === 'en' ? 'Sam → Alex' : '小林 → 小悠') + ' · ' + t('普通转账');
      await page
        .getByRole('button', { name: t('查看{0}详情').replace('{0}', incoming), exact: true })
        .first()
        .click();
      await movementDetail.getByRole('button', { name: t('确认到账'), exact: true }).click();
      const receipt = page.getByRole('dialog', { name: t('确认到账'), exact: true });
      await receipt.getByRole('button', { name: t('确认到账'), exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await receipt.waitFor({ state: 'hidden' });
      await page.keyboard.press('Escape');
      await movementDetail.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: t('记一笔往来'), exact: true }).click();
      await shot('family-entry-form');
      await navigate('小熊对话');
      await page.getByRole('button', { name: t('打开对话历史和报告'), exact: true }).click();
      await page
        .getByText(lang === 'en' ? 'Demo: prepare a grocery entry' : '演示：准备一笔买菜记录', {
          exact: true,
        })
        .click();
      await page.getByRole('region', { name: t('记录账单'), exact: true }).waitFor();
      await settle();
      await page.getByRole('region', { name: t('财务对话') }).evaluate(el => el.scrollTo(0, 0));
      if (device === 'mobile') {
        assert.ok(
          await page
            .getByRole('button', { name: t('切换账本') })
            .evaluate(el => el.getBoundingClientRect().height <= 64),
          'Mobile book switcher must fit the header',
        );
        assert.ok(
          await page
            .getByRole('textbox', { name: t('给财务助手发送消息') })
            .evaluate(el => el.getBoundingClientRect().bottom <= innerHeight),
          'Composer must stay in the viewport',
        );
      }
      const messages = page.getByRole('region', { name: t('财务对话') });
      assert.equal(await messages.getByText(new RegExp('^' + t('查询范围') + '[：:]\\s*$')).count(), 0);
      const jump = page.getByRole('button', { name: new RegExp(t('回到最新消息')) });
      const shouldJump = await messages.evaluate(
        el => el.scrollHeight - el.scrollTop - el.clientHeight > el.clientHeight,
      );
      assert.equal(await jump.isVisible(), shouldJump);
      if (shouldJump) {
        const box = await jump.boundingBox(),
          list = await messages.boundingBox();
        assert.ok(box.y >= list.y + list.height - 1);
        assert.ok(Math.abs(box.x + box.width / 2 - list.x - list.width / 2) < 2);
      }
      await shot('assistant');
      await page.getByRole('button', { name: t('打开对话历史和报告') }).click();
      await page.waitForTimeout(300);
      await shot('assistant-history');
      await page.keyboard.press('Escape');
      await navigate('我的账本');
      await page
        .getByRole('button', { name: t('切换账本') })
        .first()
        .click();
      await page.getByRole('dialog', { name: t('切换账本') }).waitFor();
      await shot('book-switcher');
      await page.keyboard.press('Escape');
      await settle();
      await page.getByRole('button', { name: t('搜索整个账本系统'), exact: true }).click();
      await page
        .getByRole('textbox', { name: t('搜索关键词'), exact: true })
        .fill(lang === 'en' ? 'milk' : '牛奶');
      await settle();
      const transactionTotals = page.getByText(t('交易结果合计'), { exact: false });
      await transactionTotals.waitFor();
      await chooseOption(page, '搜索结果排序', t('金额 · 从高到低'));
      await shot('search');
      const keyword = page.getByRole('textbox', { name: t('搜索关键词') });
      await keyword.press('ArrowDown');
      const first = page.locator('summary:focus');
      assert.equal(await first.count(), 1);
      await first.press('Enter');
      assert.equal(await first.evaluate(el => el.parentElement.open), true);
      await first.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      assert.equal(await page.locator('summary:focus').evaluate(el => el.parentElement.open), true);
      await page.getByText(t('筛选条件'), { exact: true }).click();
      await chooseOption(page, '内容类型', t('商品与记忆'));
      await settle();
      await page.getByRole('heading', { name: t('商品与记忆'), exact: true }).waitFor();
      assert.equal(await transactionTotals.count(), 0);
      await context.close();
    }
  }
  await admin.end();
  assert.deepEqual(errors, []);
  await writeFile(
    resolve(output, 'manifest.json'),
    JSON.stringify(
      {
        version: '2.0.0',
        capturedAt: new Date().toISOString(),
        data: 'Synthetic household. Seeded assistant and OCR drafts, no live model calls.',
        captures,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`Captured ${captures.length} real app screenshots.`);
  if (process.env.SCREENSHOT_AUDIT)
    await writeFile(process.env.SCREENSHOT_AUDIT, JSON.stringify(untranslated, null, 2) + '\n');
  if (process.env.CLIP_AUDIT) await writeFile(process.env.CLIP_AUDIT, JSON.stringify(clips, null, 2) + '\n');
  assert.deepEqual(untranslated, [], 'English demo UI contains untranslated labels');
} finally {
  await browser?.close();
  for (const service of services) {
    service.kill('SIGTERM');
  }
  docker('rm', '-f', container);
}
