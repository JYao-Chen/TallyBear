import { postDiscussionMessage } from './discussions';
import { randomUUID } from 'node:crypto';
import { movementBookOptions, linkMovementBook } from './family-books';
import { z } from 'zod';
import { transaction } from './db';
import { Failure } from './access';
import type { PoolClient } from 'pg';
const uuid = z.string().uuid(),
  money = z.number().int().positive().max(100000000000);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(v => !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v);
async function wallet(c: PoolClient, id: string, user: string, family: string) {
  const a = (
    await c.query('SELECT id,owner_id,family_id,archived FROM accounts WHERE id=$1 FOR UPDATE', [id])
  ).rows[0];
  if (!a || a.archived || !(a.owner_id === user || a.family_id === family))
    throw new Failure('请选择自己的钱包或本家庭共同钱包', 403);
  return a;
}
async function expense(c: PoolClient, id: string, family: string, user: string) {
  const t = (
    await c.query(
      `SELECT t.*,a.owner_id FROM transactions t JOIN books b ON b.id=t.book_id JOIN members m ON m.book_id=b.id AND m.user_id=$3 JOIN accounts a ON a.id=t.account_id WHERE t.id=$1 AND b.family_id=$2 AND t.kind='expense' AND NOT t.deleted FOR UPDATE OF t`,
      [id, family, user],
    )
  ).rows[0];
  if (!t) throw new Failure('请选择有权查看的家庭账本消费');
  return t;
}
export async function familyFinance(
  user: string,
  familyId: string,
  method: string,
  body: unknown,
  client?: PoolClient,
) {
  const family = uuid.parse(familyId);
  const run = async (c: PoolClient) => {
    // Serialize related confirmations and allocations, including repeat requests.
    const f = await c.query(
      'SELECT f.id FROM families f JOIN family_members m ON m.family_id=f.id WHERE f.id=$1 AND m.user_id=$2 FOR UPDATE OF f',
      [family, user],
    );
    if (!f.rowCount) throw new Failure('无权访问此家庭', 403);
    if (method === 'GET') {
      const people = (
        await c.query(
          'SELECT u.id,u.name,u.avatar FROM users u JOIN family_members m ON m.user_id=u.id WHERE m.family_id=$1 AND NOT u.disabled',
          [family],
        )
      ).rows;
      const wallets = (
        await c.query(
          'SELECT id,name,institution,suffix,type,owner_id,family_id FROM accounts WHERE NOT archived AND (owner_id=$1 OR family_id=$2) ORDER BY name',
          [user, family],
        )
      ).rows;
      const movements = (
        await c.query(
          `SELECT v.*,CASE WHEN a.owner_id=$2 OR a.family_id=$1 THEN v.source_id ELSE NULL END AS source_id,CASE WHEN t.owner_id=$2 OR t.family_id=$1 THEN v.target_id ELSE NULL END AS target_id,v.amount::float8 AS amount,to_char(v.date,'YYYY-MM-DD') AS date,s.name AS sender_name,r.name AS recipient_name,CASE WHEN a.owner_id=$2 OR a.family_id=$1 THEN a.name ELSE NULL END AS source_name,CASE WHEN t.owner_id=$2 OR t.family_id=$1 THEN t.name ELSE NULL END AS target_name FROM family_movements v JOIN users s ON s.id=v.sender_id LEFT JOIN users r ON r.id=v.recipient_id JOIN accounts a ON a.id=v.source_id LEFT JOIN accounts t ON t.id=v.target_id WHERE v.family_id=$1 AND (v.sender_id=$2 OR v.recipient_id=$2 OR a.family_id=$1 OR t.family_id=$1) ORDER BY v.created_at DESC`,
          [family, user],
        )
      ).rows;
      const expenses = (
        await c.query(
          `SELECT DISTINCT ON(COALESCE(t.event_id,t.id)) t.id,t.title,t.payee,t.amount::float8 AS amount,a.owner_id,u.name AS payer_name,fs.shares FROM transactions t JOIN books b ON b.id=t.book_id JOIN members m ON m.book_id=b.id AND m.user_id=$2 JOIN accounts a ON a.id=t.account_id LEFT JOIN users u ON u.id=a.owner_id LEFT JOIN family_expense_shares fs ON fs.transaction_id=t.id WHERE b.family_id=$1 AND t.kind='expense' AND NOT t.deleted ORDER BY COALESCE(t.event_id,t.id),t.created_at`,
          [family, user],
        )
      ).rows;
      const assigned = expenses.filter(e => e.shares).map(e => e.id);
      if (assigned.length) {
        const { rows } = await c.query(
          `SELECT expense_id,sender_id,coalesce(sum(amount) FILTER(WHERE status='confirmed'),0)::float8 AS paid,
         coalesce(sum(amount) FILTER(WHERE status='pending'),0)::float8 AS pending FROM family_movements
         WHERE expense_id=ANY($1::uuid[]) AND status<>'cancelled' GROUP BY expense_id,sender_id`,
          [assigned],
        );
        const amounts = new Map(
          rows.map(r => [r.expense_id + '/' + r.sender_id, { paid: r.paid, pending: r.pending }]),
        );
        for (const e of expenses) {
          if (e.shares)
            e.shares = e.shares.map((s: { userId: string }) => ({
              ...s,
              ...(amounts.get(e.id + '/' + s.userId) ?? { paid: 0, pending: 0 }),
            }));
        }
      }
      const details = (await c.query('SELECT * FROM family_movement_details WHERE user_id=$1', [user])).rows;
      const attachments = (
        await c.query(
          'SELECT id,movement_id,name,movement_purpose AS purpose FROM receipt_files WHERE user_id=$1 AND movement_id=ANY($2::uuid[]) ORDER BY created_at',
          [user, movements.map(v => v.id)],
        )
      ).rows;
      const display = await movementBookOptions(c, user);
      const links = (
        await c.query('SELECT movement_id,book_id FROM family_movement_books WHERE user_id=$1', [user])
      ).rows;
      return {
        userId: user,
        people,
        wallets,
        movements: movements.map(v => ({
          ...v,
          details: details.find(d => d.movement_id === v.id) || null,
          attachments: attachments.filter(a => a.movement_id === v.id),
          displayBookId: links.find(l => l.movement_id === v.id)?.book_id || null,
        })),
        expenses,
        ...display,
      };
    }
    const op = z
      .object({
        operation: z.enum([
          'create',
          'confirm',
          'cancel',
          'shares',
          'display',
          'edit',
          'correct-source',
          'correct-target',
          'edit-note',
        ]),
      })
      .parse(body).operation;
    if (op === 'edit-note') {
      const b = z
        .object({ id: uuid, note: z.string().trim().max(500), expectedNote: z.string().max(500) })
        .parse(body);
      const v = (
        await c.query(
          'SELECT sender_id,status,note FROM family_movements WHERE id=$1 AND family_id=$2 FOR UPDATE',
          [b.id, family],
        )
      ).rows[0];
      if (!v || v.sender_id !== user) throw new Failure('只有转出人可以修改转账留言', 403);
      if (v.status === 'cancelled') throw new Failure('已取消的转账不能修改留言');
      if (v.note !== b.expectedNote) throw new Failure('转账留言已变化，请刷新后再修改', 409);
      await c.query('UPDATE family_movements SET note=$2 WHERE id=$1', [b.id, b.note]);
      return { ok: true, note: b.note };
    }
    if (op === 'correct-source') {
      const b = z.object({ id: uuid, sourceId: uuid, expectedSourceId: uuid }).parse(body);
      const v = (
        await c.query('SELECT * FROM family_movements WHERE id=$1 AND family_id=$2 FOR UPDATE', [
          b.id,
          family,
        ])
      ).rows[0];
      if (!v || v.sender_id !== user) throw new Failure('只能由转出人更正付款钱包', 403);
      if (v.status === 'cancelled') throw new Failure('已取消的转账不能更正付款钱包');
      if (v.source_id !== b.expectedSourceId) throw new Failure('付款钱包已改变，请刷新后再更正', 409);
      const source = await wallet(c, b.sourceId, user, family);
      if (source.id === v.target_id) throw new Failure('转入与转出钱包不能相同');
      if (v.kind !== 'transfer' && source.owner_id !== user)
        throw new Failure('此用途需要使用本人的个人钱包');
      await c.query('UPDATE family_movements SET source_id=$2 WHERE id=$1', [b.id, source.id]);
      await c.query(
        'INSERT INTO family_movement_details(movement_id,user_id,note,platform,external_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(movement_id,user_id) DO UPDATE SET updated_at=now()',
        [b.id, user, '', v.platform || '', v.external_id || ''],
      );
      return { ok: true };
    }
    if (op === 'correct-target') {
      const b = z.object({ id: uuid, targetId: uuid, expectedTargetId: uuid }).parse(body);
      const v = (
        await c.query('SELECT * FROM family_movements WHERE id=$1 AND family_id=$2 FOR UPDATE', [
          b.id,
          family,
        ])
      ).rows[0];
      if (!v || v.recipient_id !== user) throw new Failure('只能由收款人更正到账钱包', 403);
      if (v.status !== 'confirmed') throw new Failure('只有已到账的转账可以更正到账钱包');
      if (v.target_id !== b.expectedTargetId) throw new Failure('到账钱包已改变，请刷新后再更正', 409);
      const target = await wallet(c, b.targetId, user, family);
      if (target.owner_id !== user) throw new Failure('请选择自己的到账钱包');
      if (target.id === v.source_id) throw new Failure('转入与转出钱包不能相同');
      await c.query('UPDATE family_movements SET target_id=$2 WHERE id=$1', [b.id, target.id]);
      await c.query(
        'INSERT INTO family_movement_details(movement_id,user_id) VALUES($1,$2) ON CONFLICT(movement_id,user_id) DO UPDATE SET updated_at=now()',
        [b.id, user],
      );
      return { ok: true };
    }
    if (op === 'edit') {
      const b = z
        .object({
          id: uuid,
          displayBookId: uuid.nullable(),
          title: z.string().trim().max(200),
          note: z.string().max(2000),
          transactionTime: z.string().regex(/^(|([01]\d|2[0-3]):[0-5]\d)$/),
          platform: z.string().trim().max(60),
          externalId: z.string().trim().max(200),
          targetId: uuid.optional(),
          expectedTargetId: uuid.optional(),
          removeAttachments: z.array(uuid).default([]),
        })
        .parse(body);
      const v = (
        await c.query('SELECT sender_id,recipient_id FROM family_movements WHERE id=$1 AND family_id=$2', [
          b.id,
          family,
        ])
      ).rows[0];
      if (!v || ![v.sender_id, v.recipient_id].includes(user))
        throw new Failure('只能编辑自己的往来记录', 403);
      if (b.targetId)
        await familyFinance(
          user,
          family,
          'POST',
          {
            operation: 'correct-target',
            id: b.id,
            targetId: b.targetId,
            expectedTargetId: b.expectedTargetId,
          },
          c,
        );
      await c.query(
        `INSERT INTO family_movement_details(movement_id,user_id,title,note,transaction_time,platform,external_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(movement_id,user_id) DO UPDATE SET title=EXCLUDED.title,note=EXCLUDED.note,transaction_time=EXCLUDED.transaction_time,platform=EXCLUDED.platform,external_id=EXCLUDED.external_id,updated_at=now()`,
        [b.id, user, b.title, b.note, b.transactionTime, b.platform, b.externalId],
      );
      await c.query(
        'UPDATE receipt_files SET movement_id=NULL,movement_purpose=NULL,temporary=true WHERE id=ANY($1::uuid[]) AND movement_id=$2 AND user_id=$3',
        [b.removeAttachments, b.id, user],
      );
      await linkMovementBook(c, user, b.id, b.displayBookId);
      return { ok: true };
    }
    if (op === 'display') {
      const b = z.object({ id: uuid, displayBookId: uuid.nullable() }).parse(body);
      const v = (
        await c.query('SELECT sender_id,recipient_id FROM family_movements WHERE id=$1 AND family_id=$2', [
          b.id,
          family,
        ])
      ).rows[0];
      if (!v || ![v.sender_id, v.recipient_id].includes(user))
        throw new Failure('只能调整自己的往来展示', 403);
      await linkMovementBook(c, user, b.id, b.displayBookId);
      return { ok: true };
    }
    if (op === 'shares') {
      const b = z
          .object({
            transactionId: uuid,
            shares: z.array(z.object({ userId: uuid, amount: z.number().int().nonnegative() })).min(1),
          })
          .parse(body),
        t = await expense(c, b.transactionId, family, user);
      if (
        (
          await c.query(
            "SELECT 1 FROM expense_claims WHERE event_id=$1 AND status IN ('pending','accepted')",
            [t.event_id || t.id],
          )
        ).rowCount
      )
        throw new Failure('这笔账已有成员认领，请先撤回认领再设置费用分担');
      if (t.owner_id !== user) throw new Failure('由实际付款人设置费用承担份额', 403);
      if (
        new Set(b.shares.map(s => s.userId)).size !== b.shares.length ||
        b.shares.reduce((n, s) => n + s.amount, 0) !== Number(t.amount)
      )
        throw new Failure('各人承担金额之和必须等于原消费金额');
      for (const s of b.shares)
        if (
          !(
            await c.query('SELECT 1 FROM family_members WHERE family_id=$1 AND user_id=$2', [
              family,
              s.userId,
            ])
          ).rowCount
        )
          throw new Failure('承担人必须是家庭成员');
      if (
        (await c.query("SELECT 1 FROM family_movements WHERE expense_id=$1 AND status<>'cancelled'", [t.id]))
          .rowCount
      )
        throw new Failure('已有结算记录，请先完成或取消当前结算，暂不支持修改份额');
      await c.query(
        'INSERT INTO family_expense_shares(transaction_id,family_id,shares,created_by) VALUES($1,$2,$3,$4) ON CONFLICT(transaction_id) DO UPDATE SET shares=EXCLUDED.shares,updated_at=now()',
        [t.id, family, JSON.stringify(b.shares), user],
      );
      return { ok: true };
    }
    if (op === 'create') {
      const b = z
        .object({
          id: uuid,
          displayBookId: uuid.nullable().optional(),
          sourceId: uuid,
          targetId: uuid.optional(),
          recipientId: uuid.optional(),
          kind: z.enum(['transfer', 'gift', 'aa', 'loan', 'repayment', 'contribution']),
          amount: money,
          date,
          note: z.string().max(500).default(''),
          expenseId: uuid.optional(),
          loanId: uuid.optional(),
          externalId: z.string().trim().max(200).optional(),
          platform: z.string().trim().max(60).default(''),
          allowSimilar: z.boolean().default(false),
        })
        .parse(body);
      const existing = (await c.query('SELECT sender_id FROM family_movements WHERE id=$1', [b.id])).rows[0];
      if (existing) {
        if (existing.sender_id !== user) throw new Failure('记录不可用', 403);
        return { ok: true };
      }
      if (
        b.externalId &&
        (
          await c.query(
            "SELECT 1 FROM family_movements WHERE family_id=$1 AND platform=$2 AND external_id=$3 AND status<>'cancelled'",
            [family, b.platform, b.externalId],
          )
        ).rowCount
      )
        throw new Failure('这笔转账流水已记录，请使用已有往来记录', 409);
      if (
        b.externalId &&
        (
          await c.query(
            'SELECT 1 FROM transactions t JOIN members m ON m.book_id=t.book_id WHERE m.user_id=$1 AND t.external_id=$2 AND NOT t.deleted',
            [user, b.externalId],
          )
        ).rowCount
      )
        throw new Failure('此流水已在账单中记录，请先核对已有账单，避免重复影响余额', 409);
      if (
        !b.allowSimilar &&
        (
          await c.query(
            "SELECT 1 FROM family_movements WHERE family_id=$1 AND sender_id=$2 AND source_id=$3 AND amount=$4 AND date=$5 AND status<>'cancelled' AND (recipient_id=$6 OR target_id=$7)",
            [family, user, b.sourceId, b.amount, b.date, b.recipientId || null, b.targetId || null],
          )
        ).rowCount
      )
        throw new Failure('已有同日同金额的家庭往来，请核对已有记录；如果确为另一笔，请勾选另记', 409);
      const source = await wallet(c, b.sourceId, user, family);
      const target = b.targetId ? await wallet(c, b.targetId, user, family) : null;
      if (target && b.recipientId) throw new Failure('收款成员与转入钱包请选择其中一个');
      if (target?.id === source.id) throw new Failure('转入与转出钱包不能相同');
      if (!target && !b.recipientId) throw new Failure('请选择收款人或共同钱包');
      if (
        b.recipientId &&
        (b.recipientId === user ||
          !(
            await c.query('SELECT 1 FROM family_members WHERE family_id=$1 AND user_id=$2', [
              family,
              b.recipientId,
            ])
          ).rowCount)
      )
        throw new Failure('请选择其他家庭成员');
      if (b.kind === 'contribution' && (!target?.family_id || source.owner_id !== user))
        throw new Failure('共同入金应从个人钱包转入家庭钱包');
      if (
        ['aa', 'loan', 'repayment', 'gift'].includes(b.kind) &&
        (source.owner_id !== user || target || !b.recipientId)
      )
        throw new Failure('此用途需要个人钱包转给另一位家庭成员');
      if (b.kind === 'aa') {
        const t = await expense(c, uuid.parse(b.expenseId), family, user);
        if (t.owner_id !== b.recipientId) throw new Failure('AA 收款人应为原消费付款人');
        const s = (
          await c.query('SELECT shares FROM family_expense_shares WHERE transaction_id=$1', [t.id])
        ).rows[0]?.shares?.find((s: any) => s.userId === user);
        if (!s) throw new Failure('请先由付款人设置这笔消费的承担份额');
        const settled = Number(
          (
            await c.query(
              "SELECT COALESCE(sum(amount),0) AS amount FROM family_movements WHERE expense_id=$1 AND sender_id=$2 AND status<>'cancelled'",
              [t.id, user],
            )
          ).rows[0].amount,
        );
        if (b.amount + settled > s.amount) throw new Failure('超过你尚未结算的承担金额');
      }
      if (b.kind === 'repayment') {
        const loan = (
          await c.query(
            "SELECT * FROM family_movements WHERE id=$1 AND family_id=$2 AND kind='loan' AND status='confirmed'",
            [uuid.parse(b.loanId), family],
          )
        ).rows[0];
        if (!loan || loan.recipient_id !== user || loan.sender_id !== b.recipientId)
          throw new Failure('请选择对应的已确认借款');
        const paid = Number(
          (
            await c.query(
              "SELECT COALESCE(sum(amount),0) AS amount FROM family_movements WHERE loan_id=$1 AND status<>'cancelled'",
              [loan.id],
            )
          ).rows[0].amount,
        );
        if (b.amount + paid > Number(loan.amount)) throw new Failure('还款金额超过剩余借款');
      }
      await c.query(
        `INSERT INTO family_movements(id,family_id,sender_id,recipient_id,source_id,target_id,kind,amount,date,note,expense_id,loan_id,status,confirmed_by,confirmed_at,external_id,platform) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CASE WHEN $13='confirmed' THEN now() ELSE NULL END,$15,$16)`,
        [
          b.id,
          family,
          user,
          target ? null : b.recipientId,
          b.sourceId,
          b.targetId || null,
          b.kind,
          b.amount,
          b.date,
          b.note,
          b.kind === 'aa' ? b.expenseId : null,
          b.kind === 'repayment' ? b.loanId : null,
          target ? 'confirmed' : 'pending',
          target ? user : null,
          b.externalId || null,
          b.platform,
        ],
      );
      await linkMovementBook(c, user, b.id, b.displayBookId);
      return { ok: true };
    }
    const b = z
        .object({
          id: uuid,
          displayBookId: uuid.nullable().optional(),
          targetId: uuid.optional(),
          reply: z.string().trim().max(2000).optional(),
        })
        .parse(body),
      v = (
        await c.query('SELECT * FROM family_movements WHERE id=$1 AND family_id=$2 FOR UPDATE', [
          b.id,
          family,
        ])
      ).rows[0];
    if (!v || ![v.sender_id, v.recipient_id].includes(user)) throw new Failure('无权处理此记录', 403);
    if (v.status !== 'pending') return { ok: true };
    if (op === 'cancel') {
      await c.query("UPDATE family_movements SET status='cancelled' WHERE id=$1", [v.id]);
      return { ok: true };
    }
    if (v.recipient_id !== user) throw new Failure('请由收款人确认到账', 403);
    if (v.kind === 'aa') {
      const t = await expense(c, v.expense_id, family, user);
      const shares =
        (await c.query('SELECT shares FROM family_expense_shares WHERE transaction_id=$1', [t.id])).rows[0]
          ?.shares || [];
      if (shares.reduce((n: number, s: any) => n + s.amount, 0) !== Number(t.amount) || t.owner_id !== user)
        throw new Failure('原消费已调整，请取消本次结算并重新核对分担');
    }
    const target = await wallet(c, uuid.parse(b.targetId), user, family);
    if (target.owner_id !== user) throw new Failure('请选择自己的到账钱包');
    await wallet(c, v.source_id, v.sender_id, family);
    await c.query(
      "UPDATE family_movements SET target_id=$2,status='confirmed',confirmed_by=$3,confirmed_at=now() WHERE id=$1",
      [v.id, target.id, user],
    );
    await linkMovementBook(c, user, v.id, b.displayBookId);
    if (b.reply)
      await postDiscussionMessage(
        c,
        user,
        { kind: 'movement', id: v.id },
        { id: randomUUID(), body: b.reply },
      );
    return { ok: true };
  };
  return client ? run(client) : transaction(run);
}
