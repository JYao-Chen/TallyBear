export type Band = { amount: number; count: number };
export type Bucket = Band & { name: string; dimension: 'hour' | 'week' | 'fixed' | 'habit' };
export type SpendingPatterns = { amounts: Band[]; buckets: Bucket[] };

export function sumBand(bands: Band[], keep: (amount: number) => boolean) {
  return bands.reduce(
    (s, b) => (keep(b.amount) ? { count: s.count + b.count, amount: s.amount + b.amount * b.count } : s),
    { count: 0, amount: 0 },
  );
}
// Nearest-rank quantile on the server's ascending histogram. Counts are
// weights, not a request to expand the entire ledger into individual values.
export function quantile(bands: Band[], fraction: number) {
  const size = bands.reduce((n, b) => n + b.count, 0);
  if (!size) return null;
  let left = Math.max(1, Math.ceil(size * fraction));
  for (const b of bands) {
    left -= b.count;
    if (left <= 0) return b.amount;
  }
  return null;
}
export function unusuallyHigh(bands: Band[]) {
  if (bands.reduce((n, b) => n + b.count, 0) < 8) return null;
  const q1 = quantile(bands, 0.25)!,
    q3 = quantile(bands, 0.75)!;
  return Math.floor(q3 + 1.5 * (q3 - q1)) + 1;
}
export function daysBefore(date: string, n: number) {
  return new Date(Date.parse(date) - n * 86400000).toISOString().slice(0, 10);
}
export const bucketNames: Record<string, string> = {
  hour: '按小时',
  week: '工作日与周末',
  fixed: '计划与弹性支出',
  habit: '消费场景',
  delivery: '外卖',
  dining: '餐饮',
  transport: '交通',
  groceries: '买菜',
  shopping: '购物',
  unknown: '未记录时间',
  allocation: '按期分摊',
  weekend: '周末',
  weekday: '工作日',
  other: '其他',
};
