import { monthRange } from './ledger-types';
import { advancePeriod } from './period';
export type Charge = {
  id: string;
  date: string;
  payee: string;
  category: string;
  accountId: string;
  amount: number;
};
export type RecurringCandidate = Charge & { history: Charge[]; next: string; increase: number };
// Candidate only. A recurring schedule must still be reviewed and saved.
export function recurringCandidates(charges: Charge[], today: string): RecurringCandidate[] {
  const groups = new Map<string, Charge[]>();
  for (const c of charges) {
    if (!c.payee.trim() || c.amount <= 0 || c.date > today) continue;
    const key = JSON.stringify([c.payee.trim(), c.accountId, c.category]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }
  const out: RecurringCandidate[] = [];
  for (const rows of groups.values()) {
    if (rows.length < 3) continue;
    rows.sort((a, b) => b.date.localeCompare(a.date));
    const [latest, second, third] = rows;
    if (second.amount !== third.amount) continue;
    if (latest.amount < second.amount) continue;
    const anchor = Math.max(...rows.slice(0, 3).map(r => Number(r.date.slice(8))));
    const firstDay = Number(third.date.slice(8));
    if (Math.abs(firstDay - Math.min(anchor, Number(monthRange(third.date.slice(0, 7)).to.slice(8)))) > 2)
      continue;
    const adjacent = (a: Charge, b: Charge) =>
      Math.abs(Date.parse(a.date) - Date.parse(advancePeriod(b.date, 'month', 1, anchor))) <= 2 * 86400000;
    if (!adjacent(latest, second) || !adjacent(second, third)) continue;
    const next = advancePeriod(latest.date, 'month', 1, anchor);
    if (Date.parse(today) - Date.parse(next) > 7 * 86400000) continue;
    out.push({ ...latest, next, history: rows.slice(0, 3), increase: latest.amount - second.amount });
  }
  return out.sort((a, b) => b.increase - a.increase || a.next.localeCompare(b.next));
}
