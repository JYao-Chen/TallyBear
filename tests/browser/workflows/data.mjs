import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
export async function run({ page, go, shot, lang }) {
  const t = (a, b) => (lang === 'en' ? b : a);
  const ctl = (role, a, b) => page.getByRole(role, { name: t(a, b), exact: true }).first();
  await go('/settings');
  await ctl('tab', '数据与隐私', 'Data and privacy').click();
  const privacy = page.getByRole('checkbox', { name: /本机隐藏|Hide card endings/ });
  await privacy.check();
  await ctl('combobox', '临时图片', 'Temporary images').selectOption('30');
  await ctl('button', '保存保留设置', 'Save retention settings').click();
  await ctl('button', '确认并保存', 'Confirm and save').click();
  await ctl('button', '下载个人备份', 'Download personal backup').click();
  const wait = page.waitForEvent('download');
  await ctl('button', '下载 ZIP', 'Download ZIP').click();
  const dl = await wait;
  assert.match(dl.suggestedFilename(), /^TallyBear-.*\.zip$/);
  const zip = unzipSync(await readFile(await dl.path()));
  assert.ok(JSON.parse(strFromU8(zip['transactions.json'])).length >= 30);
  assert.ok(JSON.parse(strFromU8(zip['wallets.json'])).length > 0);
  await dl.delete();
  await page
    .getByText(/已生成 ·|Ready ·/)
    .first()
    .waitFor();
  await shot('backup');
  await go('/');
  await page.getByRole('heading', { name: /••••/ }).first().waitFor();
  await go('/settings');
  await ctl('tab', '数据与隐私', 'Data and privacy').click();
  assert.equal(await ctl('combobox', '临时图片', 'Temporary images').inputValue(), '30');
  await ctl('combobox', '临时图片', 'Temporary images').selectOption('7');
  await ctl('button', '保存保留设置', 'Save retention settings').click();
  await ctl('button', '确认并保存', 'Confirm and save').click();
}
