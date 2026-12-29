import assert from 'node:assert/strict';
export async function run({ page, go, lang, shot, w, db, uid }) {
  const en = lang === 'en',
    t = (a, b) => (en ? b : a);
  const button = (a, b) => page.getByRole('button', { name: t(a, b), exact: true }).first();
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        setTimeout(() => {
          this.onresult({ results: [[{ transcript: 'Lunch 35' }]] });
          this.onend();
        }, 150);
      }
      abort() {}
    };
  });
  await go('/entry');
  const more = button('继续识别 / 添加图片', 'Add text or images');
  if (await more.isVisible()) await more.click();
  await button('语音记账', 'Voice entry').click();
  await button('开始听写', 'Start dictation').click();
  await button('填入记账栏', 'Use text').click();
  assert.ok((await page.locator('textarea').first().inputValue()).includes('Lunch 35'));
  await button('手动填写', 'Fill manually').click();
  const sample = 'pad-' + w + '-' + Date.now();
  await page
    .getByRole('form')
    .first()
    .getByRole('textbox', { name: t('账目标题', 'Transaction title'), exact: true })
    .fill(sample);
  await button('金额计算器', 'Amount calculator').click();
  const pad = page.getByRole('dialog', { name: t('金额计算器', 'Amount calculator') });
  for (const key of [t('清空', 'Clear'), '7', '×', '3'])
    await pad.getByRole('button', { name: key, exact: true }).click();
  await shot('calculator');
  await button('使用结果并保存这笔账', 'Apply & save this entry').click();
  await button('撤销', 'Undo').waitFor();
  assert.equal(
    (
      await db.query(
        'SELECT amount::int FROM transactions WHERE created_by=$1 AND title=$2 AND NOT deleted',
        [uid, sample],
      )
    ).rows[0].amount,
    2100,
  );
  await button('撤销', 'Undo').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: t('确认', 'Confirm'), exact: true })
    .click();
}
