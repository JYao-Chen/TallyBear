import type { PoolClient } from 'pg';
import { z } from 'zod';
import { db, transaction } from './db';
import { Failure } from './access';
import {
  convertForeign,
  recordSchema,
  type EntryRecord,
  type ListedRecord,
  type ForeignAmount,
  type Related,
} from '@/lib/entry-records';
import { deployment } from '@/lib/deployment';
import { claimBookVisibility } from './claim-visibility';

export async function storeForeign(
  c: PoolClient,
  user: string,
  book: string,
  id: string,
  foreign: ForeignAmount,
  amount: number,
) {
  if (foreign.currency === deployment().currency || convertForeign(foreign) !== amount)
    throw new Failure('请核对原币金额、汇率与本位币金额');
  await c.query(
    'INSERT INTO personal_entry_records(user_id,book_id,transaction_id,original_currency) VALUES($1,$2,$3,$4)',
    [user, book, id, foreign],
  );
}
const select = `t.id, t.title,t.category,t.kind,t.payee,t.amount::float8 AS amount,to_char(t.date,'YYYY-MM-DD') AS date,
 COALESCE(d.favorite,false) AS favorite,COALESCE(d.asset,'') AS asset,
 COALESCE(to_char(d.warranty_until,'YYYY-MM-DD'),'') AS warranty,COALESCE(d.reimbursement,'none') AS reimbursement,
 COALESCE(d.invoice,'') AS invoice,d.invoice_file AS file,d.original_currency AS foreign,COALESCE(d.version,0) AS version`;
export async function listPersonalRecords(user: string, book: string, p: URLSearchParams) {
  const id = z.string().uuid().nullable().parse(p.get('id'));
  if (id) {
    const result = await db.query<ListedRecord>(
      `SELECT ${select}
    FROM transactions t LEFT JOIN personal_entry_records d ON d.user_id=$1 AND d.book_id=t.book_id AND d.transaction_id=t.id
    WHERE t.book_id=$2 AND t.id=$3 AND NOT t.deleted`,
      [user, book, id],
    );
    if (!result.rowCount) throw new Failure('记录不存在或已删除', 404);
    return result.rows[0];
  }
  const filter = z
    .enum(['all', 'favorite', 'warranty', 'reimburse', 'invoice', 'foreign'])
    .parse(p.get('filter') || 'all');
  const where = {
    all: 'TRUE',
    favorite: 'd.favorite',
    warranty: "d.asset<>'' OR d.warranty_until IS NOT NULL",
    reimburse: "d.reimbursement<>'none'",
    invoice: "d.invoice<>'' OR d.invoice_file IS NOT NULL",
    foreign: 'd.original_currency IS NOT NULL',
  }[filter];
  const q = z
    .string()
    .trim()
    .max(160)
    .parse(p.get('q') || '');
  const { rows } = await db.query<ListedRecord>(
    `SELECT ${select}
    FROM personal_entry_records d JOIN transactions t ON t.id=d.transaction_id AND t.book_id=d.book_id
    WHERE d.user_id=$1 AND d.book_id=$2 AND NOT t.deleted AND (${where})
    AND (d.favorite OR d.asset<>'' OR d.warranty_until IS NOT NULL OR d.reimbursement<>'none' OR d.invoice<>'' OR d.invoice_file IS NOT NULL OR d.original_currency IS NOT NULL)
    AND position(lower($3) in lower(concat_ws(' ',d.asset,d.invoice,t.title,t.payee,t.category,t.product,t.order_id)))>0
    ORDER BY d.warranty_until NULLS LAST,d.updated_at DESC,t.id`,
    [user, book, q],
  );
  return rows;
}

export async function savePersonalRecord(user: string, book: string, raw: unknown) {
  const v = recordSchema.parse(raw);
  return transaction(async c => {
    const tx = (
      await c.query(
        `SELECT amount::float8 amount,kind FROM transactions WHERE book_id=$1 AND id=$2 AND NOT deleted FOR UPDATE`,
        [book, v.id],
      )
    ).rows[0];
    if (!tx) throw new Failure('记录不存在或已删除', 404);
    const old = (
      await c.query(
        'SELECT version,invoice_file FROM personal_entry_records WHERE user_id=$1 AND book_id=$2 AND transaction_id=$3 FOR UPDATE',
        [user, book, v.id],
      )
    ).rows[0];
    if ((old?.version ?? 0) !== v.version) throw new Failure('记录已被其他成员修改，请刷新后再试', 409);
    if (
      v.foreign &&
      (v.foreign.currency === deployment().currency || convertForeign(v.foreign) !== tx.amount)
    )
      throw new Failure('请核对原币金额、汇率与本位币金额');
    if (v.reimbursement !== 'none' && tx.kind !== 'expense') throw new Failure('只有支出可以跟踪报销');
    if (v.file && v.file !== old?.invoice_file) {
      const result = await c.query(
        'UPDATE receipt_files SET temporary=false WHERE id=$1 AND user_id=$2 AND book_id=$3 AND temporary AND movement_id IS NULL',
        [v.file, user, book],
      );
      if (!result.rowCount) throw new Failure('小票附件不存在或没有访问权限', 403);
    }
    const { rows } = await c.query(
      `INSERT INTO personal_entry_records (user_id,book_id,transaction_id,favorite,asset,warranty_until,reimbursement,invoice,invoice_file,original_currency)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (user_id,book_id,transaction_id) DO UPDATE SET favorite=$4,asset=$5,warranty_until=$6,reimbursement=$7,invoice=$8,invoice_file=$9,original_currency=$10,updated_at=now(),version=personal_entry_records.version+1
    RETURNING version`,
      [
        user,
        book,
        v.id,
        v.favorite,
        v.asset,
        v.warranty || null,
        v.reimbursement,
        v.invoice,
        v.file,
        v.foreign,
      ],
    );
    if (old?.invoice_file && v.file !== old.invoice_file)
      await c.query(
        'UPDATE receipt_files SET temporary=true WHERE id=$1 AND user_id=$2 AND NOT EXISTS(SELECT 1 FROM transaction_receipts WHERE file_id=$1)',
        [old.invoice_file, user],
      );
    return { ...v, version: rows[0].version } satisfies EntryRecord;
  });
}
export async function similarEntries(book: string, id: string, kind: 'payee' | 'product') {
  const match =
    kind === 'payee'
      ? "t.payee<>'' AND lower(trim(t.payee))=lower(trim(x.payee))"
      : `
    (x.product<>'' AND t.product=x.product) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(x.line_items) a
      JOIN jsonb_array_elements(t.line_items) b ON a->>'name'=b->>'name'
      WHERE COALESCE(a->>'kind','item')='item' AND COALESCE(b->>'kind','item')='item')`;
  return (
    await db.query<Related>(
      `SELECT t.id,t.title,t.category,t.payee,t.amount::float8 AS amount,to_char(t.date,'YYYY-MM-DD') AS date
    FROM transactions t JOIN transactions x ON t.book_id=x.book_id AND x.id=$2 AND NOT x.deleted
    WHERE t.book_id=$1 AND t.id<>x.id AND NOT t.deleted AND ${claimBookVisibility()} AND (${match})
    ORDER BY t.date DESC,t.created_at DESC,t.id`,
      [book, id],
    )
  ).rows;
}
