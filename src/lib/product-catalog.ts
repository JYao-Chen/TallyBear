export type Unit = 'kg' | 'L' | 'piece';
export type Pack = { size: number; unit: Unit };
export type LabelKind = 'product' | 'merchant';
export type CatalogLabel = { kind: LabelKind; source: string; label: string; pack: Pack | null };
export type MonthlyPrice = { name: string; month: string; amount: number; quantity: number; unit: Unit };

// Parse exactly one physical measure. Only explicit multipliers and marked packs
// are safe: an adjacent number may be a model number or an unrelated promotion.
export function productPack(name: string): Pack | null {
  const text = name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  if (/[+赠~～]/.test(text) || /加量|买\d送|\d[-–]\d/.test(text)) return null;
  const measures = [
    ...text.matchAll(/(\d+(?:\.\d+)?)(kg|ml|g|l|千克|公斤|克|毫升|升|斤)(?![a-wyz]|x(?!\d))/g),
  ];
  const piece = '(?:袋|包|盒|罐|瓶|件|支|听|个|片|枚|条|卷|pcs?|pieces?)';
  if (!measures.length) {
    const count = text.match(new RegExp('(?:^|[^.0-9x*×])([0-9]+)' + piece + '(?:装)?$'));
    return count && Number(count[1]) > 0 && Number(count[1]) <= 1e6
      ? { size: Number(count[1]), unit: 'piece' }
      : null;
  }
  if (measures.length !== 1) return null;
  const [match, num, u] = measures[0];
  const start = measures[0].index!;
  const before = text.slice(0, start),
    after = text.slice(start + match.length);
  const prefix = before.match(new RegExp('(?:^|[^.0-9x*×])([0-9]+)' + piece + '?[x*×]$'));
  const suffix = after.match(
    new RegExp('^(?:[x*×]([0-9]+)' + piece + '?|([0-9]+)' + piece + '装)(?:装)?(?:$|[)）/])'),
  );
  if (prefix && suffix) return null;
  if (
    (/[×*]|\dx/.test(before) && !prefix) ||
    (/[×*]|x\d/.test(after) && !suffix) ||
    (!suffix && new RegExp('[0-9]' + piece).test(after))
  )
    return null;
  const packs = Number(prefix?.[1] ?? suffix?.[1] ?? suffix?.[2] ?? 1);
  const size = (Number(num) * packs) / (['g', 'ml', '克', '毫升'].includes(u) ? 1000 : u === '斤' ? 2 : 1);
  if (!Number.isFinite(size) || size <= 0 || size > 1e6) return null;
  return { size, unit: ['l', 'ml', '升', '毫升'].includes(u) ? 'L' : 'kg' };
}

export function comparableBasket(prices: MonthlyPrice[]) {
  const observations = new Map<string, Map<string, { amount: number; quantity: number }>>();
  const months = new Set<string>();
  const units = new Map<string, Unit>();
  const mixed = new Set<string>();
  for (const p of prices) {
    if (!(p.amount > 0 && p.quantity > 0)) continue;
    if (units.has(p.name) && units.get(p.name) !== p.unit) mixed.add(p.name);
    units.set(p.name, p.unit);
    months.add(p.month);
    if (!observations.has(p.name)) observations.set(p.name, new Map());
    const records = observations.get(p.name)!;
    const row = records.get(p.month) ?? { amount: 0, quantity: 0 };
    row.amount += p.amount;
    row.quantity += p.quantity;
    records.set(p.month, row);
  }
  if (months.size < 3) return null;
  const sorted = [...months].sort();
  const first = sorted[0],
    last = sorted.at(-1)!;
  const items = [...observations]
    .flatMap(([name, records]) => {
      if (mixed.has(name) || records.size < 3) return [];
      const base = records.get(first),
        latest = records.get(last);
      if (!base || !latest) return [];
      // The same quantities in each period isolate price changes from changes in purchases.
      return [
        {
          name,
          unit: units.get(name)!,
          quantity: base.quantity,
          base: base.amount,
          current: (base.quantity * latest.amount) / latest.quantity,
        },
      ];
    })
    .sort((a, b) => b.base - a.base);
  if (items.length < 2) return null;
  const base = items.reduce((sum, x) => sum + x.base, 0);
  const current = items.reduce((sum, x) => sum + x.current, 0);
  return { first, last, items, base, current, index: Math.round((current * 1000) / base) / 10 };
}
export type Basket = NonNullable<ReturnType<typeof comparableBasket>>;
