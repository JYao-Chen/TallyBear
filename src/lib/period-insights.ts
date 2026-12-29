import { monthRange, type LedgerReport } from './ledger-types';
import type { ReportRange } from './report-period';

export function shiftMonth(month: string, by: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + by);
  return date.toISOString().slice(0, 7);
}

export function comparisonRanges(month: string, today: string) {
  const current = monthRange(month),
    previous = monthRange(shiftMonth(month, -1));
  if (month === today.slice(0, 7)) {
    current.to = today;
    previous.to = previous.to.slice(0, 8) + [today.slice(8), previous.to.slice(8)].sort()[0];
  }
  return { current, previous };
}
export function cumulative(daily: LedgerReport['daily'], range: ReportRange) {
  const byDay = new Map(daily.map(d => [d.date, d.expense]));
  const series: number[] = [0];
  for (let i = 1; i <= Number(range.to.slice(8)); i++) {
    const date = range.from.slice(0, 8) + String(i).padStart(2, '0');
    series.push(series[i - 1] + (byDay.get(date) ?? 0));
  }
  return series;
}

export function budgetPace(month: string, today: string, remaining: number) {
  const start = month < today.slice(0, 7) ? 0 : month === today.slice(0, 7) ? Number(today.slice(8)) : 1;
  if (!start) return null;
  const days = Number(monthRange(month).to.slice(8)) - start + 1;
  return { days, daily: Math.floor(Math.max(0, remaining) / days) };
}

export function categoryChanges(current: LedgerReport['categories'], previous: LedgerReport['categories']) {
  const now = new Map(current.map(c => [c.name, c.value]));
  const prior = new Map(previous.map(c => [c.name, c.value]));
  return [...new Set([...now.keys(), ...prior.keys()])]
    .map(name => {
      const value = now.get(name) ?? 0,
        before = prior.get(name) ?? 0;
      return { name, value, before, change: value - before };
    })
    .filter(row => row.change)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

export function priorRange(range: ReportRange, year = false): ReportRange {
  if (year) {
    const back = (date: string) => {
      const month = shiftMonth(date.slice(0, 7), -12);
      return month + '-' + [date.slice(8), monthRange(month).to.slice(8)].sort()[0];
    };
    return { from: back(range.from), to: back(range.to) };
  }
  if (range.from.endsWith('-01') && monthRange(range.to.slice(0, 7)).to === range.to) {
    const [a, b] = [range.from, range.to].map(d => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)));
    return {
      from: shiftMonth(range.from.slice(0, 7), a - b - 1) + '-01',
      to: monthRange(shiftMonth(range.from.slice(0, 7), -1)).to,
    };
  }
  const span = Date.parse(range.to) - Date.parse(range.from) + 86400000;
  const back = (d: string) => new Date(Date.parse(d) - span).toISOString().slice(0, 10);
  return { from: back(range.from), to: back(range.to) };
}

export function expenseDrivers(
  now: { purchases: number; gross: number; expense: number },
  before: { purchases: number; gross: number; expense: number },
) {
  // Hold the previous average fixed for volume, then attribute the remainder to price.
  const change = now.expense - before.expense;
  const volume = !before.purchases
    ? now.gross
    : Math.round(((now.purchases - before.purchases) * before.gross) / before.purchases);
  const average = now.gross - before.gross - volume;
  const refunds = change - volume - average;
  return { change, volume, average, refunds };
}
