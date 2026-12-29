import { budgetProjection } from '@/lib/planning';
import { monthRange } from '@/lib/ledger-types';
import { recurringDates, type ForecastSchedule } from '@/lib/forecast';
import type { Bucket } from '@/lib/spending-patterns';
import { z } from 'zod';
import { db, transaction } from './db';
import { Failure } from './access';
import { listAssets } from './accounts';
import { walletFunds } from './domain/stats/wallets';
import { report } from './reports';
import { recordingDate, validEntryDate } from '@/lib/entry-time';
import {
  budgetRanges,
  creditAmounts,
  cycleSchema,
  periodSchema,
  periodTotals,
  statementDates,
  targetSchema,
  type BudgetStatus,
  type CreditCycle,
  type CreditStatus,
  type Goal,
  type PeriodPlan,
} from '@/lib/planning';

const key = z.object({ id: z.string().uuid(), version: z.number().int().positive() });
function changed(n: number | null) {
  if (!n) throw new Failure('数据已变化，请刷新后再试', 409);
  return { ok: true };
}

export async function periodPlans(book: string, at: string) {
  if (!validEntryDate(at)) throw new Failure('日期无效');
  const { rows } = await db.query<PeriodPlan>(
    `SELECT id,name,category,kind,amount::float8 AS amount,to_char(start_date,'YYYY-MM-DD') AS start,to_char(end_date,'YYYY-MM-DD') AS "end",anchor_day AS day,carry,version FROM budget_periods WHERE book_id=$1 ORDER BY start_date DESC,name,id`,
    [book],
  );
  const plans: BudgetStatus[] = [];
  for (const plan of rows) {
    const ranges = budgetRanges(plan, at);
    const params = new URLSearchParams({ from: ranges[0].from, to: ranges.at(-1)!.to, limit: '1' });
    if (plan.category) params.set('category', plan.category);
    const result = await report(book, params);
    plans.push({
      ...plan,
      periods: periodTotals(plan, ranges, result.daily),
      unresolved: !!result.excludedCosts?.length,
    });
  }
  return plans;
}
export async function changePeriod(book: string, method: string, raw: unknown) {
  if (method === 'DELETE') {
    const v = key.parse(raw);
    return changed(
      (
        await db.query('DELETE FROM budget_periods WHERE book_id=$1 AND id=$2 AND version=$3', [
          book,
          v.id,
          v.version,
        ])
      ).rowCount,
    );
  }
  const p = periodSchema.parse(raw);
  const args = [book, p.id, p.name, p.category, p.kind, p.amount, p.start, p.end, p.day, p.carry];
  if (!p.version) {
    await db.query(
      'INSERT INTO budget_periods(book_id,id,name,category,kind,amount,start_date,end_date,anchor_day,carry) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      args,
    );
    return { ok: true };
  }
  return changed(
    (
      await db.query(
        'UPDATE budget_periods SET name=$3,category=$4,kind=$5,amount=$6,start_date=$7,end_date=$8,anchor_day=$9,carry=$10,version=version+1 WHERE book_id=$1 AND id=$2 AND version=$11',
        [...args, p.version],
      )
    ).rowCount,
  );
}

type CreditAccount = {
  id: string;
  name: string;
  owner_id?: string;
  type: string;
  opening: number;
  archived: boolean;
};
export async function cycleStatus(user: string, available?: CreditAccount[], today = recordingDate()) {
  const cards: CreditAccount[] = (available || (await listAssets(user))).filter(
    a => a.type === 'credit' && !a.archived && a.owner_id === user,
  );
  if (!cards.length) return [];
  const settings = await db.query<CreditCycle>(
    `SELECT account_id AS "accountId",statement_day AS "statementDay",payment_day AS "paymentDay",version
 FROM credit_cycles WHERE account_id=ANY($1::uuid[])`,
    [cards.map(a => a.id)],
  );
  const result: CreditStatus[] = [];
  for (const cycle of settings.rows) {
    const card = cards.find(c => c.id === cycle.accountId)!;
    const dates = statementDates(today, cycle);
    const funds = await walletFunds([card], dates.statement, today);
    const closing =
      funds.summary.openingBalance + (funds.daily.find(d => d.date === dates.statement)?.balanceDelta || 0);
    const incoming = funds.rows
      .filter(r => r.date > dates.statement && r.balanceDelta > 0)
      .reduce((n, r) => n + r.balanceDelta, 0);
    const { rows } = await db.query<{ prior: number; now: number; applied: number }>(
      `
   WITH base AS (
     SELECT p.id,p.event_id,p.principal, min(t.date) AS purchase FROM installment_plans p
     JOIN transactions t ON t.event_id=p.event_id AND NOT t.deleted AND t.kind='expense'
     WHERE p.account_id=$1 GROUP BY p.id
   ), credits AS (
     SELECT p.id,r.date,r.principal amount FROM base p JOIN installment_payments r ON r.plan_id=p.id AND NOT r.voided
     UNION ALL
     SELECT plan,date,amount FROM (
       SELECT DISTINCT ON(p.id,COALESCE(r.event_id,r.id)) p.id plan,r.date,r.amount FROM base p
       JOIN transactions original ON original.event_id=p.event_id JOIN transactions r ON r.refund_of=original.id
       WHERE NOT r.deleted AND r.account_id=$1 AND r.kind='refund'
       ORDER BY p.id,COALESCE(r.event_id,r.id),r.created_at,r.id
     ) refunds
   ), debts AS (
     SELECT b.id,b.purchase,b.principal,
     COALESCE(sum(c.amount) FILTER(WHERE c.date<=$2),0) previous_paid,
     COALESCE(sum(c.amount) FILTER(WHERE c.date<=$3),0) paid
     FROM base b LEFT JOIN credits c ON c.id=b.id GROUP BY b.id,b.purchase,b.principal
   ) SELECT COALESCE(sum(greatest(0,principal-previous_paid)) FILTER(WHERE purchase<=$2),0)::float8 AS prior,
     COALESCE(sum(greatest(0,principal-paid)),0)::float8 AS now,
     COALESCE(sum(least(principal,paid)-least(principal,previous_paid)),0)::float8 AS applied
     FROM debts WHERE purchase<=$3`,
      [card.id, dates.statement, today],
    );
    const debts = rows[0];
    result.push({
      ...cycle,
      ...dates,
      name: card.name,
      closing,
      ...creditAmounts(
        closing,
        funds.summary.closingBalance,
        Math.max(0, incoming - debts.applied),
        debts.now,
        debts.prior,
      ),
    });
  }
  return result;
}

export async function changeCycle(user: string, raw: unknown) {
  const v = cycleSchema.parse(raw);
  return transaction(async c => {
    const permitted = await c.query(
      "SELECT id FROM accounts WHERE id=$1 AND owner_id=$2 AND NOT archived AND type='credit' FOR UPDATE",
      [v.accountId, user],
    );
    if (!permitted.rowCount) throw new Failure('没有此信用账户的管理权限', 403);
    const args = [v.accountId, v.statementDay, v.paymentDay];
    if (!v.version) {
      await c.query('INSERT INTO credit_cycles(account_id,statement_day,payment_day) VALUES($1,$2,$3)', args);
      return { ok: true };
    }
    return changed(
      (
        await c.query(
          'UPDATE credit_cycles SET statement_day=$2,payment_day=$3,version=version+1 WHERE account_id=$1 AND version=$4',
          [...args, v.version],
        )
      ).rowCount,
    );
  });
}

const canView = `((g.family_id IS NULL AND g.owner_id=$1) OR EXISTS(SELECT 1 FROM family_members m WHERE m.family_id=g.family_id AND m.user_id=$1))`;
export async function listGoals(user: string, id: string | null) {
  const family = z.string().uuid().nullable().parse(id);
  const { rows } = await db.query<Goal>(
    `SELECT g.id,g.title,g.family_id "familyId",g.target::float8 AS target,to_char(g.due_date,'YYYY-MM-DD') AS due,
 g.archived,g.version,(g.owner_id=$1 OR EXISTS(SELECT 1 FROM families f WHERE f.id=g.family_id AND f.owner_id=$1)) editable,
 COALESCE(sum(s.amount) FILTER(WHERE s.user_id=$1),0)::float8 mine,COALESCE(sum(s.amount),0)::float8 total,
 COALESCE(json_agg(json_build_object('id',u.id,'name',u.name,'amount',s.amount) ORDER BY u.name) FILTER(WHERE s.amount>0),'[]'::json) members
 FROM saving_targets g LEFT JOIN saving_shares s ON s.target_id=g.id LEFT JOIN users u ON u.id=s.user_id
 WHERE g.family_id IS NOT DISTINCT FROM $2::uuid AND ${canView}
 GROUP BY g.id ORDER BY g.archived,g.due_date,g.title`,
    [user, family],
  );
  return rows;
}

const goalChange = z.discriminatedUnion('op', [
  targetSchema.extend({ op: z.literal('save') }),
  key.extend({ op: z.literal('progress'), amount: z.number().int().min(0).max(100000000000) }),
  key.extend({ op: z.literal('archive'), archived: z.boolean() }),
]);
export async function changeGoal(user: string, raw: unknown) {
  const v = goalChange.parse(raw);
  return transaction(async c => {
    if (v.op === 'save' && !v.version) {
      if (
        v.familyId &&
        !(
          await c.query('SELECT 1 FROM family_members WHERE family_id=$1 AND user_id=$2 FOR SHARE', [
            v.familyId,
            user,
          ])
        ).rowCount
      )
        throw new Failure('只有家庭成员可以管理共同目标', 403);
      await c.query(
        'INSERT INTO saving_targets(id,owner_id,family_id,title,target,due_date) VALUES($1,$2,$3,$4,$5,$6)',
        [v.id, user, v.familyId, v.title, v.target, v.due],
      );
      return { ok: true };
    }
    const row = (
      await c.query(
        `SELECT g.*, (g.owner_id=$1 OR EXISTS(SELECT 1 FROM families f WHERE f.id=g.family_id AND f.owner_id=$1)) editable FROM saving_targets g WHERE g.id=$2 AND ${canView} FOR UPDATE`,
        [user, v.id],
      )
    ).rows[0];
    if (!row) throw new Failure('储蓄目标不存在', 404);
    if (v.version !== row.version) throw new Failure('数据已变化，请刷新后再试', 409);
    if (v.op === 'progress') {
      if (row.archived) throw new Failure('请先恢复目标');
      await c.query(
        'INSERT INTO saving_shares(target_id,user_id,amount) VALUES($1,$2,$3) ON CONFLICT(target_id,user_id) DO UPDATE SET amount=$3',
        [v.id, user, v.amount],
      );
      await c.query('UPDATE saving_targets SET version=version+1 WHERE id=$1', [v.id]);
    } else {
      if (!row.editable) throw new Failure('没有目标管理权限', 403);
      if (v.op === 'archive')
        await c.query('UPDATE saving_targets SET archived=$2,version=version+1 WHERE id=$1', [
          v.id,
          v.archived,
        ]);
      else
        await c.query(
          'UPDATE saving_targets SET title=$2,target=$3,due_date=$4,version=version+1 WHERE id=$1',
          [v.id, v.title, v.target, v.due],
        );
    }
    return { ok: true };
  });
}

export async function monthlyBudgetProjection(book: string, user: string) {
  const today = recordingDate(),
    month = today.slice(0, 7),
    range = monthRange(month);
  const rows = (
    await db.query<{ name: string }>(`SELECT category AS name FROM budgets WHERE book_id=$1 AND month=$2`, [
      book,
      month,
    ])
  ).rows;
  if (!rows.length) return null;
  const filters = new URLSearchParams({ ...range, to: today, profile: 'spending', limit: '1' });
  for (const { name } of rows) filters.append('category', name);
  const actual = await report(book, filters);
  const variable =
    actual.patterns.buckets.find((b: Bucket) => b.dimension === 'fixed' && b.name === 'other')?.amount || 0;
  const full = await report(book, new URLSearchParams({ ...range, limit: '1' }));
  if (actual.excludedCosts?.length || full.excludedCosts?.length) throw new Failure('部分分摊需要重新核对');
  const posted = full.categories.reduce(
    (n: number, row: { name: string; value: number }) =>
      n + (rows.some(r => r.name === row.name) ? row.value : 0),
    0,
  );
  const plans = (
    await db.query<ForecastSchedule>(
      `SELECT s.name,s.value,s.frequency,s.interval_count,s.anchor_day,to_char(s.next_date,'YYYY-MM-DD') AS next_date
    FROM bill_schedules s WHERE s.user_id=$1 AND s.book_id=$2 AND NOT s.paused AND NOT s.amortize
      AND s.value->>'kind'='expense' AND s.value->>'category'=ANY($3::text[])`,
      [user, book, rows.map(r => r.name)],
    )
  ).rows;
  const future = plans
    .flatMap(p =>
      recurringDates(p, today, range.to).map(date => ({ date, name: p.name, amount: p.value.amount })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  return budgetProjection(today, posted, variable, future);
}
