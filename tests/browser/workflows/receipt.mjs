import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
export async function run({ page, go, shot, db, uid, origin, book, lang }) {
  const file = await page.request.post(origin + '/api/receipts?book=' + book, {
    headers: { origin, 'content-type': 'image/png' },
    data: await readFile('tests/fixtures/itemized-receipt.png'),
  });
  assert.equal(file.status(), 200);
  const id = (await file.json()).data.split('/').at(-1);
  const original = (
    await db.query("SELECT value FROM entry_drafts WHERE user_id=$1 AND book_id=$2 AND section='intake'", [
      uid,
      book,
    ])
  ).rows[0]?.value;
  const candidate = {
    id: randomUUID(),
    kind: 'expense',
    amount: 3100,
    date: '2026-09-13',
    title: 'Noon example',
    payee: 'Lunch Cafe',
    accountId: '',
    category: lang === 'en' ? 'Meals' : '餐饮',
    note: '',
    lineItems: [
      { name: 'Beef noodles', quantity: 2, unitPrice: 1800, amount: 3600 },
      { name: 'Order discount', kind: 'discount', amount: -500 },
    ],
    attachmentIds: [id],
    marks: [
      { field: 'amount', label: '3100', file: id, box: [32, 561, 385, 618] },
      { field: 'item', label: 'Beef noodles', file: id, box: [32, 301, 630, 358] },
    ],
  };
  await db.query(
    "insert into entry_drafts(user_id,book_id,section,value) values($1,$2,'intake',$3) on conflict(user_id,book_id,section) do update set value=$3,version=entry_drafts.version+1",
    [uid, book, { text: '', entries: [candidate] }],
  );
  try {
    await go('/entry');
    await page
      .getByRole('button', { name: /Noon example/ })
      .first()
      .click();
    const locate = page.getByRole('group', { name: /在原图中定位|Find on original/ });
    await locate.getByRole('button', { name: /31\.00/ }).click();
    await page.locator('[data-highlight=amount]').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('aside img')].every(v => v.complete));
    await shot('receipt-amount');
    await locate.getByRole('button', { name: 'Beef noodles' }).click();
    const point = page.locator('[data-highlight=item]');
    await point.waitFor();
    assert.equal(await point.evaluate(el => el.style.top), '30.1%');
    await shot('receipt-product');
    await page.keyboard.press('Escape');
    await go('/');
  } finally {
    if (original)
      await db.query(
        "update entry_drafts set value=$3,version=version+1 where user_id=$1 and book_id=$2 and section='intake'",
        [uid, book, original],
      );
    else
      await db.query("delete from entry_drafts where user_id=$1 and book_id=$2 and section='intake'", [
        uid,
        book,
      ]);
  }
}
