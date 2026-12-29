import { lineItemKind, settlementTotals, verifyItemTotal, type LineItem } from './line-items';

export type ProductSummary = {
  name: string;
  count: number;
  latest: string;
  total: number | null;
  missing: number;
};
export type Purchase = {
  id: string;
  date: string;
  payee: string;
  platform: string;
  quantity: number | null;
  price: number | null;
  allocated: number | null;
  subtotal: number | null;
};
export type ProductOrder = {
  id: string;
  date: string;
  payee: string;
  platform: string;
  amount: number;
  line_items: LineItem[];
};

// Distribute a verified order discount in cents. Fees stay with the order.
// Largest remainders absorb the last cents without changing the recorded bill.
export function discountShares(items: LineItem[], paid: number) {
  const { goods, discount } = settlementTotals(items);
  if (
    items.some(i => !Number.isSafeInteger(i.amount)) ||
    verifyItemTotal(items, paid).status !== 'verified' ||
    goods <= 0 ||
    discount > goods
  )
    return null;
  const shares = Array<number>(items.length).fill(0);
  const remainders: { i: number; r: number }[] = [];
  let left = discount;
  items.forEach((item, i) => {
    if (lineItemKind(item) !== 'item') return;
    const portion = BigInt(item.amount!) * BigInt(discount);
    shares[i] = Number(portion / BigInt(goods));
    left -= shares[i];
    remainders.push({ i, r: Number(portion % BigInt(goods)) });
  });
  remainders.sort((a, b) => b.r - a.r);
  for (const { i } of remainders.slice(0, left)) shares[i]++;
  return shares;
}

export function purchases(orders: ProductOrder[], name: string): Purchase[] {
  return orders.flatMap(({ id, date, payee, platform, amount, line_items: items }) => {
    const shares = discountShares(items, amount);
    return items.flatMap((item, i) => {
      if (lineItemKind(item) !== 'item' || item.name !== name) return [];
      const quantity = item.quantity ?? null,
        subtotal = item.amount ?? null;
      return [
        {
          id,
          date,
          payee,
          platform,
          quantity,
          subtotal,
          price: item.unitPrice ?? (quantity && subtotal !== null ? subtotal / quantity : null),
          allocated: shares && quantity && subtotal !== null ? (subtotal - shares[i]) / quantity : null,
        },
      ];
    });
  });
}
export function priceSummary(rows: Purchase[], key: 'price' | 'allocated') {
  let lowest: number | null = null,
    latest: number | null = null,
    latestDate = '',
    sum = 0,
    quantity = 0;
  for (const row of rows) {
    const price = row[key];
    if (price === null) continue;
    if (lowest === null || price < lowest) lowest = price;
    if (latest === null || row.date > latestDate) {
      latest = price;
      latestDate = row.date;
    }
    if (row.quantity) {
      sum += price * row.quantity;
      quantity += row.quantity;
    }
  }
  return { lowest, latest, average: quantity ? sum / quantity : null };
}

// Only unambiguous single pack labels. Leave ambiguous sizes and bundles unconverted.
export function packSize(name: string) {
  const normalized = name.normalize('NFKC').toLowerCase();
  if (/[×*]|\dx\d|\d\s*(?:包|袋|瓶|盒|罐|件|支|听|箱|装)|加量|赠/.test(normalized)) return null;
  const matches = [...normalized.matchAll(/(\d+(?:\.\d+)?)\s*(kg|ml|g|l|千克|公斤|克|毫升|升)(?![a-z])/g)];
  if (matches.length !== 1 || !Number(matches[0][1])) return null;
  const [, size, unit] = matches[0];
  const divisor = ['g', 'ml', '克', '毫升'].includes(unit) ? 1000 : 1;
  return { size: Number(size) / divisor, unit: ['ml', 'l', '毫升', '升'].includes(unit) ? 'L' : 'kg' };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function purchaseRhythm(rows: Purchase[], key: 'price' | 'allocated') {
  const dates = [...new Set(rows.map(r => r.date))].sort();
  if (dates.length < 3) return null;
  const gaps = dates.slice(1).map((d, i) => (Date.parse(d) - Date.parse(dates[i])) / 86400000);
  const typicalDays = Math.round(median(gaps));
  const latest = dates.at(-1)!;
  const prior = rows.filter(r => r.date !== latest);
  const before = priceSummary(prior, key).average;
  const current = priceSummary(
    rows.filter(r => r.date === latest),
    key,
  ).average;
  return {
    typicalDays,
    next: new Date(Date.parse(latest) + typicalDays * 86400000).toISOString().slice(0, 10),
    aboveAverage:
      current !== null && before !== null && before > 0 && Math.round(current) > Math.round(before)
        ? { current, before, percent: Math.round(((current - before) * 1000) / before) / 10 }
        : null,
  };
}
