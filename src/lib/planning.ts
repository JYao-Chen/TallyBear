import { z } from 'zod';
import { validEntryDate } from './entry-time';
import { advancePeriod } from './period';
import { monthRange, type LedgerReport } from './ledger-types';
import { shiftMonth } from './period-insights';
const date = z.string().refine(validEntryDate, '日期无效');
const day = z.number().int().min(1).max(31);
const amount = z.number().int().positive().max(100000000000);
const id = z.string().uuid();
const version = z.number().int().nonnegative();
export const periodSchema = z
  .object({
    id,
    version,
    name: z.string().trim().min(1).max(80),
    kind: z.enum(['month', 'year', 'payday', 'custom']),
    start: date,
    end: date.nullable(),
    day,
    category: z.string().trim().max(60),
    amount,
    carry: z.boolean(),
  })
  .refine(
    v => (v.kind === 'custom' ? v.end !== null && v.end >= v.start && !v.carry : v.end === null),
    '请检查预算周期和结转设置',
  );
export type PeriodPlan = z.infer<typeof periodSchema>;
export const periodNames = { month: '按月', year: '按年', payday: '发薪周期', custom: '起止日期' };
export function monthDay(month: string, day: number) {
  return month + '-' + String(Math.min(day, Number(monthRange(month).to.slice(8)))).padStart(2, '0');
}
const yesterday = (s: string) => new Date(Date.parse(s) - 86400000).toISOString().slice(0, 10);
export function firstBudgetDay(p: Pick<PeriodPlan, 'start' | 'day' | 'kind'>) {
  if (p.kind === 'custom') return p.start;
  if (p.kind === 'year') return p.start.slice(0, 4) + '-01-01';
  return monthDay(p.start.slice(0, 7), p.kind === 'month' ? 1 : p.day);
}
export function budgetRanges(plan: PeriodPlan, at: string) {
  if (plan.kind === 'custom') return [{ from: plan.start, to: plan.end! }];
  const ranges: { from: string; to: string }[] = [];
  let cursor = firstBudgetDay(plan);
  const every = plan.kind === 'year' ? 'year' : 'month';
  const anchor = plan.kind === 'payday' ? plan.day : 1;
  do {
    const next = advancePeriod(cursor, every, 1, anchor);
    ranges.push({ from: cursor, to: yesterday(next) });
    cursor = next;
  } while (cursor <= at);
  return plan.carry ? ranges : ranges.slice(-1);
}

export function periodTotals(
  plan: PeriodPlan,
  ranges: ReturnType<typeof budgetRanges>,
  days: LedgerReport['daily'],
) {
  let carry = 0,
    index = 0;
  const ordered = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return ranges.map(({ from, to }) => {
    let spent = 0;
    while (index < ordered.length && ordered[index].date <= to) {
      if (ordered[index].date >= from) spent += ordered[index].expense;
      index++;
    }
    const target = plan.amount + carry,
      remaining = target - spent;
    const result = { from, to, target, spent, carry, remaining };
    carry = plan.carry ? Math.max(0, remaining) : 0;
    return result;
  });
}
export type BudgetStatus = PeriodPlan & { periods: ReturnType<typeof periodTotals>; unresolved: boolean };

export const cycleSchema = z.object({ accountId: id, statementDay: day, paymentDay: day, version });
export type CreditCycle = z.infer<typeof cycleSchema>;
export function statementDates(today: string, cycle: Pick<CreditCycle, 'statementDay' | 'paymentDay'>) {
  const current = today.slice(0, 7);
  const month = monthDay(current, cycle.statementDay) > today ? shiftMonth(current, -1) : current;
  const statement = monthDay(month, cycle.statementDay);
  const next = monthDay(shiftMonth(month, 1), cycle.statementDay);
  function due(end: string) {
    const thisMonth = monthDay(end.slice(0, 7), cycle.paymentDay);
    return thisMonth > end ? thisMonth : monthDay(shiftMonth(end.slice(0, 7), 1), cycle.paymentDay);
  }
  return {
    from: advancePeriod(monthDay(shiftMonth(month, -1), cycle.statementDay), 'day', 1),
    statement,
    due: due(statement),
    next,
    nextDue: due(next),
  };
}

// The posted statement is reduced by repayments and credits applied after
// closing. Principal owed under an installment plan follows its own schedule.
export function creditAmounts(
  closing: number,
  current: number,
  credited: number,
  installment: number,
  oldInstallment: number,
) {
  const outstanding = Math.max(0, -current);
  const planned = Math.min(outstanding, installment);
  const ordinary = outstanding - planned;
  const billed = Math.min(ordinary, Math.max(0, -closing - oldInstallment - credited));
  return { outstanding, planned, billed, unbilled: ordinary - billed };
}
export type CreditStatus = CreditCycle &
  ReturnType<typeof statementDates> &
  ReturnType<typeof creditAmounts> & { name: string; closing: number };

export const targetSchema = z.object({
  id,
  version,
  title: z.string().trim().min(1).max(100),
  familyId: id.nullable(),
  target: amount,
  due: date,
});
export type Goal = z.infer<typeof targetSchema> & {
  mine: number;
  total: number;
  editable: boolean;
  archived: boolean;
  members: { id: string; name: string; amount: number }[];
};

export type BudgetProjection = {
  posted: number;
  expected: number;
  fixed: number;
  variable: number;
  through: string;
  schedules: { date: string; name: string; amount: number }[];
};
export function budgetProjection(
  today: string,
  posted: number,
  variableToDate: number,
  schedules: BudgetProjection['schedules'],
): BudgetProjection {
  const through = monthRange(today.slice(0, 7)).to;
  const elapsed = Number(today.slice(8)),
    remaining = Number(through.slice(8)) - elapsed;
  const variable = Math.round((variableToDate * remaining) / elapsed);
  const fixed = schedules.reduce((n, s) => n + s.amount, 0);
  return { through, posted, fixed, variable, expected: posted + variable + fixed, schedules };
}
