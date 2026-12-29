import { productPack, type CatalogLabel, type Pack, type Unit } from './product-catalog';
import { lineItemKind, settlementTotals, verifyItemTotal, type LineItem } from './line-items';

export type ProductSummary = {
  name: string;
  count: number;
  latest: string;
  total: number | null;
  missing: number;
  sources?: string[];
};
export type Purchase = {
  source: string;
  merchant: string;
  pack: Pack | null;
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

export function purchases(orders: ProductOrder[], name: string, labels: CatalogLabel[] = []): Purchase[] {
  const products = new Map(labels.filter(l => l.kind === 'product').map(l => [l.source, l]));
  const shops = new Map(labels.filter(l => l.kind === 'merchant').map(l => [l.source, l.label]));
  return orders.flatMap(({ id, date, payee, platform, amount, line_items: items }) => {
    const shares = discountShares(items, amount);
    return items.flatMap((item, i) => {
      const correction = products.get(item.name);
      if (lineItemKind(item) !== 'item' || (correction?.label ?? item.name) !== name) return [];
      const quantity = item.quantity ?? null,
        subtotal = item.amount ?? null;
      return [
        {
          id,
          date,
          source: item.name,
          pack: correction?.pack ?? productPack(item.name),
          merchant: payee,
          payee: shops.get(payee) ?? payee,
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

export function perUnit(rows: Purchase[], unit: Unit) {
  return rows.flatMap(row => {
    if (row.pack?.unit !== unit) return [];
    const { size } = row.pack;
    return [
      {
        ...row,
        quantity: row.quantity === null ? null : row.quantity * size,
        price: row.price === null ? null : row.price / size,
        allocated: row.allocated === null ? null : row.allocated / size,
      },
    ];
  });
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
