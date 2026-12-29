import { z } from 'zod';
import { db } from './db';
import { claimBookVisibility } from './claim-visibility';
import { purchases, type ProductOrder, type ProductSummary } from '@/lib/product-prices';
import { validEntryDate } from '@/lib/entry-time';
import { detailOrder } from '@/lib/detail-sort';
const date = z.string().refine(validEntryDate);
const params = z
  .object({ from: date, to: date, name: z.string().min(1).max(160).optional() })
  .refine(p => p.from <= p.to, '结束日期不能早于开始日期');

export async function productPrices(book: string, query: URLSearchParams) {
  const { from, to, name } = params.parse(Object.fromEntries(query));
  const args = [book, from, to];
  const scope = `t.book_id=$1 AND t.date BETWEEN $2 AND $3 AND NOT t.deleted AND t.kind='expense'
    AND jsonb_array_length(t.line_items)>0 AND ${claimBookVisibility()}`;
  if (name) {
    const { rows } = await db.query<ProductOrder>(
      `SELECT t.id,to_char(t.date,'YYYY-MM-DD') AS date,t.payee,t.platform,t.amount::float8 AS amount,t.line_items
      FROM transactions t WHERE ${scope} AND t.line_items @> $4::jsonb ORDER BY ${detailOrder('date_desc', 'amount', 'id', true, 't.')}`,
      [...args, JSON.stringify([{ name }])],
    );
    return { rows: purchases(rows, name) };
  }
  const { rows } = await db.query<ProductSummary>(
    `SELECT i->>'name' AS name, count(DISTINCT t.id)::int AS count,
    to_char(max(t.date),'YYYY-MM-DD') AS latest,sum((i->>'amount')::numeric)::float8 AS total,
    count(*) FILTER (WHERE i->>'amount' IS NULL)::int AS missing
    FROM transactions t CROSS JOIN LATERAL jsonb_array_elements(t.line_items) i
    WHERE ${scope} AND COALESCE(i->>'kind','item')='item' AND COALESCE((i->>'amount')::numeric,0)>=0 AND COALESCE(i->>'name','')<>''
    GROUP BY 1 ORDER BY count DESC,latest DESC,name`,
    args,
  );
  return { rows };
}
