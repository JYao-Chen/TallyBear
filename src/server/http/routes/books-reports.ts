import { financeDimensions } from '@/lib/finance-query';
import { statements, changeStatement } from '@/server/statement-batches';
import { recordingDate } from '@/lib/entry-time';
import { recurringCandidates, type Charge } from '@/lib/recurring';
import { productPrices, setLabels } from '@/server/product-prices';
import { claimBookVisibility } from '@/server/claim-visibility';
import { detailOrder, detailSorts } from '@/lib/detail-sort';
import { itemReport } from '@/server/finance-items';
import { LIST_PAGE_SIZE } from '@/lib/pagination';
import { search } from '@/server/search';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { member, type User } from '@/server/auth';
import { attachWalletBalances } from '@/server/wallet-history';
import { report, personalWalletReport, personalExpenseReport, exportCSV } from '@/server/reports';
import { type Route, uuid } from '../handler';

async function reportBooks(book: string, requested: string[], user: User) {
  const ids = requested.length
    ? z
        .array(z.string().uuid())
        .min(1)
        .parse([...new Set(requested)])
    : [book];
  for (const id of ids) await member(id, user);
  return ids;
}

export const routes: Route[] = [
  {
    method: 'GET',
    pattern: '/books/:book/brief',
    auth: 'user',
    handler: async ({ params: { book }, user }) => {
      return NextResponse.json(
        (
          await db.query(
            `SELECT
    (SELECT count(*)::int FROM transactions t WHERE t.book_id=$1 AND NOT t.deleted AND kind='refund' AND refund_of IS NULL AND ${claimBookVisibility()}) refunds,
    (SELECT COALESCE(sum((summary->>'pending')::int),0)::int FROM statement_batches WHERE book_id=$1 AND user_id=$2 AND state='review') pending,
    (SELECT count(*)::int FROM ai_jobs WHERE book_id=$1 AND user_id=$2 AND kind='assistant' AND status IN ('queued','running')) tasks`,
            [book, user.id],
          )
        ).rows[0],
      );
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/reconciliation',
    auth: 'user',
    handler: async ({ params: { book }, query, user }) =>
      NextResponse.json(await statements(book, user, query)),
  },
  {
    method: 'POST',
    pattern: '/books/:book/reconciliation',
    auth: 'user',
    handler: async ({ params: { book }, user, body }) =>
      NextResponse.json(await changeStatement(book, user, body)),
  },
  {
    method: 'GET',
    pattern: '/books/:book/recurring',
    auth: 'user',
    handler: async ({ params: { book }, user }) => {
      const today = recordingDate();
      const { rows } = await db.query<Charge>(
        `SELECT t.id,t.payee,t.category,t.account_id AS "accountId",t.amount::float8 AS amount,to_char(t.date,'YYYY-MM-DD') AS date
      FROM transactions t JOIN accounts a ON t.account_id=a.id
      WHERE t.book_id=$1 AND a.owner_id=$2 AND t.created_by=$2 AND NOT a.archived
      AND NOT t.deleted AND t.kind='expense' AND t.date BETWEEN $3::date-115 AND $3::date AND t.payee<>''
      AND ${claimBookVisibility()}
      AND NOT EXISTS (SELECT 1 FROM bill_schedules s WHERE s.user_id=$2 AND s.book_id=$1
        AND s.value->>'accountId'=t.account_id::text AND s.value->>'payee'=t.payee)`,
        [book, user.id, today],
      );
      return NextResponse.json(recurringCandidates(rows, today));
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/products',
    auth: 'user',
    handler: async ({ params: { book }, user, query }) =>
      NextResponse.json(await productPrices(book, user.id, query)),
  },
  {
    method: 'PUT',
    pattern: '/books/:book/products',
    auth: 'user',
    handler: async ({ params: { book }, user, body }) =>
      NextResponse.json(await setLabels(book, user.id, body)),
  },
  {
    method: 'GET',
    pattern: '/books/:book/chart-details',
    auth: 'user',
    handler: async ({ user: u, query }) => {
      const p = query,
        metric = p.get('metric');
      const ids = z.array(z.string().uuid()).min(1).parse(p.getAll('book'));
      for (const id of ids) await member(id, u);
      if (metric && ['item_amount', 'unit_price', 'quantity'].includes(metric))
        return NextResponse.json(
          await itemReport(
            ids,
            p,
            u.id,
            metric as 'item_amount' | 'unit_price' | 'quantity',
            z.enum(financeDimensions).parse(p.get('dimension') || 'product'),
          ),
        );
      if (p.get('scope') === 'personal_wallet') return NextResponse.json(await personalWalletReport(u.id, p));
      if (p.get('scope') === 'personal_expense')
        return NextResponse.json(await personalExpenseReport(u.id, p, ids));
      return NextResponse.json(await report(ids, p, u.id));
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/transaction-balance',
    auth: 'user',
    handler: async ({ user: u, query, params: { book } }) => {
      const id = uuid.parse(query.get('id'));
      const rows = (
        await db.query('SELECT id,event_id FROM transactions WHERE id=$1 AND book_id=$2 AND NOT deleted', [
          id,
          book,
        ])
      ).rows;
      const result = await attachWalletBalances(u.id, rows);
      return NextResponse.json(
        (result[0] as { wallet_balances?: unknown[] } | undefined)?.wallet_balances || [],
      );
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/report',
    auth: 'user',
    handler: async ({ user: u, query, params: { book } }) => {
      const p = query,
        requested = p.getAll('book');
      const ids = await reportBooks(book, requested, u);
      const personal = p.get('scope') === 'personal_expense';
      return NextResponse.json(
        personal
          ? await personalExpenseReport(u.id, p, requested.length ? ids : undefined)
          : p.get('scope') === 'personal_wallet'
            ? await personalWalletReport(u.id, p)
            : await report(ids, p, u.id),
      );
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/export',
    auth: 'user',
    handler: async ({ user: u, query, params: { book }, locale }) => {
      const p = query,
        requested = p.getAll('book');
      const ids = await reportBooks(book, requested, u);
      const personal = p.get('scope') === 'personal_expense';
      return new Response(
        await exportCSV(
          personal && !requested.length
            ? (await db.query('SELECT book_id FROM members WHERE user_id=$1', [u.id])).rows.map(
                r => r.book_id,
              )
            : ids,
          p,
          locale,
          p.get('scope')?.startsWith('personal_') ? u.id : undefined,
        ),
        {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename=ledger.csv',
            'Cache-Control': 'no-store',
          },
        },
      );
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/refund-options',
    auth: 'user',
    handler: async ({ user: u, query, params: { book } }) => {
      const params = new URLSearchParams(query);
      if (!params.get('exclude')) params.delete('exclude');
      params.set('book', book);
      params.set('entity', 'transaction');
      params.set('kind', 'expense');
      params.set('state', 'active');
      const result = await search(u.id, params);
      return NextResponse.json(result.rows.map((r: { detail: unknown }) => r.detail));
    },
  },
  {
    method: 'GET',
    pattern: '/books/:book/attention',
    auth: 'user',
    handler: async ({ query, params: { book } }) => {
      const trash = query.get('mode') === 'trash',
        sort = z.enum(detailSorts).parse(query.get('sort') || 'date_desc');
      const offset = z.coerce
        .number()
        .int()
        .min(0)
        .parse(query.get('offset') || 0);
      return NextResponse.json(
        (
          await db.query(
            `SELECT t.*,t.amount::float8 AS amount,to_char(t.date,'YYYY-MM-DD') AS date,a.name AS account_name,u.name AS creator_name FROM transactions t JOIN accounts a ON a.id=t.account_id JOIN users u ON u.id=t.created_by WHERE t.book_id=$1 AND t.deleted=$2 AND ($2 OR ${claimBookVisibility()}) AND ($2 OR (jsonb_array_length(t.line_items)>0 AND (EXISTS(SELECT 1 FROM jsonb_array_elements(t.line_items) item WHERE item->>'amount' IS NULL) OR (SELECT sum((item->>'amount')::bigint) FROM jsonb_array_elements(t.line_items) item)<>t.amount))) ORDER BY ${detailOrder(sort, 't.amount', 't.id', true, 't.')} LIMIT $4 OFFSET $3`,
            [book, trash, offset, LIST_PAGE_SIZE],
          )
        ).rows,
      );
    },
  },
];
