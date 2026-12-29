import { z } from 'zod';
import {
  allocation,
  transferKey,
  type ActivityPlan,
  type ActivitySuggestion,
} from '@/lib/settlement-preview';
import { db, transaction, withConnection } from './db';
import { accessibleActivity, activityReport } from './activities';
import { claimBookVisibility } from './claim-visibility';
import { Failure } from './access';

const number = z.number().int().safe().nonnegative();
const edit = z
  .object({
    version: number,
    rule: z.string().trim().max(100).optional(),
    split: z
      .object({
        total: number.positive(),
        mode: z.enum(['equal', 'weight', 'fixed']),
        people: z
          .array(z.object({ name: z.string().trim().min(1).max(40), paid: number, weight: number }))
          .min(2)
          .max(100),
        settled: z.array(z.string().max(7)).max(99),
      })
      .optional(),
  })
  .refine(b => Boolean(b.split) !== (b.rule !== undefined));

export async function activityPlan(user: string, id: string): Promise<ActivityPlan> {
  await accessibleActivity(user, id);
  const { rows } = await db.query<ActivityPlan>(
    'SELECT version,split,rule FROM activity_plans WHERE activity_id=$1 AND user_id=$2',
    [id, user],
  );
  return rows[0] ?? { version: 0, split: null, rule: '' };
}
export async function saveActivityPlan(user: string, id: string, body: unknown) {
  const { version, split, rule } = edit.parse(body);
  return transaction(c =>
    withConnection(c, async () => {
      const key = z.string().uuid().parse(id);
      await c.query('SELECT id FROM activities WHERE id=$1 FOR UPDATE', [key]);
      const old = await activityPlan(user, id);
      if (old.version !== version) throw new Failure('分摊或推荐规则已更新，请重新打开', 409);
      if (split) {
        const { totals } = await activityReport(user, id, new URLSearchParams({ limit: '1' }));
        if (split.total !== totals.expense - totals.refund)
          throw new Failure('活动净支出已变化，请刷新后重新分摊', 409);
        if (new Set(split.people.map(p => p.name)).size !== split.people.length)
          throw new Failure('请用不同名称区分参与者');
        const result = allocation(split.total, split.people, split.mode);
        if (
          !result ||
          new Set(split.settled).size !== split.settled.length ||
          split.settled.some(id => !result.transfers.some(t => transferKey(t) === id))
        )
          throw new Failure('请核对垫付、分摊金额和结算记录');
      }
      const { rows } = await c.query<ActivityPlan>(
        `INSERT INTO activity_plans(activity_id,user_id,split,rule) VALUES($1,$2,$3,$4)
     ON CONFLICT(activity_id,user_id) DO UPDATE SET version=activity_plans.version+1,split=excluded.split,rule=excluded.rule
     RETURNING version,split,rule`,
        [id, user, split ?? old.split, rule ?? old.rule],
      );
      return rows[0];
    }),
  );
}

export async function suggestActivityEntries(user: string, id: string, book: string) {
  const activity = await accessibleActivity(user, id);
  const key = z.string().uuid().parse(book);
  const { rows } = await db.query<ActivitySuggestion>(
    `WITH candidates AS (
  SELECT t.id,t.title,t.payee,t.category,t.amount::float8 AS amount,to_char(t.date,'YYYY-MM-DD') AS date,
   coalesce(p.rule<>'' AND strpos(lower(t.payee),lower(p.rule))>0,false) AS rule,
   t.payee<>'' AND EXISTS (SELECT 1 FROM activity_entries e JOIN transactions old ON old.id=e.transaction_id
     WHERE e.activity_id=$1 AND old.book_id=t.book_id AND old.payee=t.payee AND NOT old.deleted AND (e.owner_id=$2 OR $6)
     AND ${claimBookVisibility('old')}) AS "similar"
  FROM transactions t JOIN members m ON m.book_id=t.book_id AND m.user_id=$2 AND m.role<>'viewer'
  LEFT JOIN activity_plans p ON p.user_id=$2 AND p.activity_id=$1
  WHERE t.book_id=$3 AND t.kind='expense' AND NOT t.deleted AND ${claimBookVisibility()}
   AND ($4::date IS NULL OR t.date>=$4) AND ($5::date IS NULL OR t.date<=$5)
   AND NOT EXISTS (SELECT 1 FROM activity_entries ae JOIN activities a ON a.id=ae.activity_id
     JOIN transactions attached ON attached.id=ae.transaction_id
     WHERE COALESCE(attached.event_id,attached.id)=COALESCE(t.event_id,t.id)
     AND (ae.owner_id=$2 OR EXISTS (SELECT 1 FROM family_members fm WHERE fm.family_id=a.family_id AND fm.user_id=$2))))
 SELECT * FROM candidates WHERE rule OR "similar" OR ($4::date IS NOT NULL AND $5::date IS NOT NULL)
 ORDER BY rule DESC,"similar" DESC,date DESC,id LIMIT 8`,
    [id, user, key, activity.startsOn, activity.endsOn, !!activity.family_id],
  );
  return rows;
}
