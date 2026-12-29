// Local English OCR baseline on project fixtures and generated receipts only.
// No configured provider, API keys, user images or application database.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import assert from 'node:assert/strict';
const path = name => new URL('../tests/fixtures/' + name, import.meta.url);
const labels = JSON.parse(readFileSync(path('receipt-truth.json'), 'utf8'));
const synthetic = [
  [
    'Central Market',
    'Groceries',
    'M-9380',
    [
      ['Pears', 680],
      ['Rice', 2490],
      ['Milk', 1540],
    ],
  ],
  [
    'City Bookstore',
    'Books',
    'B-1596',
    [
      ['Atlas', 12000],
      ['Discount', -1500],
    ],
  ],
  ['Rail Station', 'Transit', 'T-5550', [['Express ticket', 8650]]],
  [
    'Noodle Cafe',
    'Dining',
    'D-2777',
    [
      ['Tea', 300],
      ['Tea', 300],
      ['Mixed noodles', 1450],
    ],
  ],
  [
    'Fresh Grocery',
    'Groceries',
    'M-8112',
    [
      ['Orange', 395],
      ['Honey', 985],
      ['Delivery', 215],
    ],
  ],
  [
    'Town Books',
    'Books',
    'B-6862',
    [
      ['Notebook', 675],
      ['Pencil', 85],
    ],
  ],
];
const baseline = bytes =>
  execFileSync('tesseract', ['stdin', 'stdout', '-l', 'eng', '--psm', '6'], {
    input: bytes,
    encoding: 'utf8',
    env: { ...process.env, OMP_THREAD_LIMIT: '1' },
  }).trim();
function extract(lines) {
  const category = /cafe|restaurant|noodles/i.test(lines)
    ? 'Dining'
    : /market|grocery/i.test(lines)
      ? 'Groceries'
      : /books/i.test(lines)
        ? 'Books'
        : /rail|taxi/i.test(lines)
          ? 'Transit'
          : null;
  const amount = lines.match(/total(?:\s+paid)?\s*:?\s*CNY\s*([0-9]+\.\d\d)/i)?.[1];
  const order = lines.match(/^Order\s+([A-Z]+-[\d-]+)/m)?.[1] ?? null;
  const items = [];
  const used = new Set();
  for (const line of lines.split('\n')) {
    if (/^total/i.test(line)) continue;
    const match = line.match(/^(.+?)\s*CNY\s*(-?\d+\.\d\d)\s*$/i);
    if (!match) continue;
    const row = match[1].match(/^(\d{2})\./)?.[1];
    if (row && used.has(row)) continue;
    if (row) used.add(row);
    const name = match[1]
      .replace(/^\d{2}\.\s*/, '')
      .replace(/\s*\d+\s*x\s*CNY.*|\s+[gq]?qty\s*\d+\s*$|:$/i, '')
      .trim();
    items.push([name, Math.round(Number(match[2]) * 100)]);
  }
  return { category, amount: amount ? Math.round(Number(amount) * 100) : null, order, items };
}
const results = [];
const key = ([name, cents]) => name.toLowerCase().replace(/\s/g, '') + '=' + cents;
function measure(sample, group, text, expected) {
  const parsed = extract(text);
  const observed = parsed.items.map(key);
  let matched = 0;
  for (const item of expected.items.map(key)) {
    const i = observed.indexOf(item);
    if (i >= 0) {
      matched++;
      observed.splice(i, 1);
    }
  }
  results.push({
    sample,
    group,
    amount: parsed.amount === expected.amount,
    category: parsed.category === expected.category,
    order: expected.order ? expected.order === parsed.order : null,
    items: { matched, expected: expected.items.length, extra: observed.length },
    predicted: parsed,
  });
}
for (const entry of labels)
  measure(
    entry.images[0],
    'fixture',
    entry.images.map(name => baseline(readFileSync(path(name)))).join('\n'),
    entry,
  );
measure(
  'overlapping slices',
  'variant',
  ['order-part1.png', 'order-part2.png'].map(name => baseline(readFileSync(path(name)))).join('\n'),
  labels[2],
);
for (const [i, [store, category, order, items]] of synthetic.entries()) {
  const amount = items.reduce((n, [, paid]) => n + paid, 0);
  const lines = [
    store,
    'Order ' + order,
    ...items.map(([item, cents]) => item + '    CNY ' + (cents / 100).toFixed(2)),
    'TOTAL PAID: CNY ' + (amount / 100).toFixed(2),
  ];
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="' +
    (lines.length * 64 + 32) +
    '"><rect width="100%" height="100%" fill="white"/>' +
    lines
      .map(
        (line, n) =>
          '<text font-family="DejaVu Sans" font-size="34" x="36" y="' +
          (52 + 64 * n) +
          '">' +
          line +
          '</text>',
      )
      .join('') +
    '</svg>';
  const bytes = await sharp(Buffer.from(svg))
    .resize({ width: i % 2 ? 550 : 800 })
    .jpeg({ quality: 75 })
    .toBuffer();
  measure('local-' + (i + 1), 'synthetic', baseline(bytes), { amount, items, category, order });
}
const independent = results.filter(x => x.group !== 'variant');
const fields = ['amount', 'category', 'order'];
const metrics = Object.fromEntries(
  fields.map(field => [
    field,
    {
      matched: independent.filter(x => x[field]).length,
      expected: independent.filter(x => x[field] !== null).length,
    },
  ]),
);
metrics.items = independent.reduce(
  (a, x) => ({
    matched: a.matched + x.items.matched,
    expected: a.expected + x.items.expected,
    extra: a.extra + x.items.extra,
  }),
  { matched: 0, expected: 0, extra: 0 },
);
assert.equal(independent.length, labels.length + synthetic.length);
console.log(
  JSON.stringify(
    { method: 'local Tesseract eng psm6 and field rules', independent: independent.length, metrics, results },
    null,
    2,
  ),
);
