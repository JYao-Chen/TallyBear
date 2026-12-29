import type { CreditStatus } from './planning';
import { advancePeriod, type PeriodUnit } from './period';
import type { InstallmentDue } from './installments';
export type ForecastWallet = {
  id: string;
  balance: number;
  archived: boolean;
  type: string;
  owner_id: string | null;
};
export type ForecastSchedule = {
  name: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval_count: number;
  next_date: string;
  anchor_day: number;
  value: { kind: string; accountId: string; amount: number };
};
export type ForecastPlan = {
  name: string;
  account_id: string;
  remaining: number;
  dues: (InstallmentDue & { remaining: number })[];
};
export type ForecastEvent = {
  date: string;
  name: string;
  amount: number;
  kind: 'bill' | 'income' | 'installment' | 'credit';
};
export type Forecast = {
  today: string;
  cash: number;
  creditReserve: number;
  overdue: number;
  events: ForecastEvent[];
};
const units: Record<ForecastSchedule['frequency'], PeriodUnit> = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
  yearly: 'year',
};
export function recurringDates(bill: ForecastSchedule, today: string, last: string) {
  const dates: string[] = [];
  const unit = units[bill.frequency];
  let date = bill.next_date;
  if (date < today && (unit === 'day' || unit === 'week')) {
    const interval = (unit === 'day' ? 1 : 7) * bill.interval_count;
    date = advancePeriod(
      date,
      'day',
      Math.ceil((Date.parse(today) - Date.parse(date)) / 86400000 / interval) * interval,
    );
  }
  for (; date <= last; date = advancePeriod(date, unit, bill.interval_count, bill.anchor_day)) {
    if (date >= today) dates.push(date);
  }
  return dates;
}
export function makeForecast(
  today: string,
  user: string,
  wallets: ForecastWallet[],
  plans: ForecastPlan[],
  schedules: ForecastSchedule[],
  cycles: CreditStatus[] = [],
): Forecast {
  const own = wallets.filter(w => w.owner_id === user && !w.archived);
  const liquid = own.filter(w => ['bank', 'wechat', 'alipay', 'cash'].includes(w.type));
  const credits = own.filter(w => w.type === 'credit');
  const cash = liquid.reduce((n, w) => n + w.balance, 0);
  const last = advancePeriod(today, 'day', 89);
  const events: ForecastEvent[] = [];
  let creditReserve = 0,
    overdue = 0;
  for (const account of credits) {
    const debts = plans.filter(plan => plan.account_id === account.id);
    // Installment principal is already in the credit balance. Reserve only
    // the non-installment debt now, and apply each outstanding principal once.
    const cycle = cycles.find(row => row.accountId === account.id);
    if (cycle) {
      for (const [date, amount] of [
        [cycle.due, cycle.billed],
        [cycle.nextDue, cycle.unbilled],
      ] as const) {
        if (!amount) continue;
        if (date < today) creditReserve += amount;
        else if (date <= last) events.push({ date, name: cycle.name, kind: 'credit', amount: -amount });
      }
    } else creditReserve += Math.max(0, -account.balance - debts.reduce((n, p) => n + p.remaining, 0));
    for (const plan of debts) {
      for (const due of plan.dues) {
        if (!due.remaining || due.date > last) continue;
        if (due.date < today) overdue += due.remaining;
        else events.push({ date: due.date, name: plan.name, amount: -due.remaining, kind: 'installment' });
      }
    }
  }
  for (const bill of schedules) {
    const { kind, accountId, amount } = bill.value;
    if (kind !== 'income' && kind !== 'expense') continue;
    if (
      !liquid.some(w => w.id === accountId) &&
      !(kind === 'expense' && credits.some(w => w.id === accountId))
    )
      continue;
    for (const date of recurringDates(bill, today, last)) {
      events.push({
        date,
        name: bill.name,
        amount: kind === 'income' ? amount : -amount,
        kind: kind === 'income' ? 'income' : 'bill',
      });
    }
  }
  return { today, cash, creditReserve, overdue, events: events.sort((a, b) => a.date.localeCompare(b.date)) };
}
export function simulateForecast(
  data: Forecast,
  days: number,
  reserve: number,
  extra: number,
  incomeCut = 0,
) {
  const { today, events } = data;
  let available = data.cash - data.creditReserve - data.overdue - reserve - extra;
  const start = available;
  const end = days === 1 ? today : advancePeriod(today, 'day', days - 1);
  const upcoming = events
    .filter(e => e.date <= end)
    .map(e => (e.kind === 'income' ? { ...e, amount: Math.round((e.amount * (100 - incomeCut)) / 100) } : e));
  const points = [];
  const changes = new Map<string, number>();
  for (const e of upcoming) changes.set(e.date, (changes.get(e.date) || 0) + e.amount);
  for (let date = today; date <= end; date = advancePeriod(date, 'day', 1)) {
    available += changes.get(date) ?? 0;
    points.push({ date, value: available });
  }
  const income = upcoming.reduce((n, e) => n + Math.max(0, e.amount), 0);
  const outgoing = upcoming.reduce((n, e) => n + Math.max(0, -e.amount), 0);
  return {
    start,
    available,
    outgoing,
    income,
    upcoming,
    points,
    end,
    shortfall: start < 0 ? today : points.find(p => p.value < 0)?.date,
  };
}
