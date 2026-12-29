import { z } from 'zod';
import { db } from './db';
import { claimBookVisibility } from './claim-visibility';
import { purchases, type ProductOrder, type ProductSummary } from '@/lib/product-prices';
import { productPack, comparableBasket, type CatalogLabel } from '@/lib/product-catalog';
import { validEntryDate } from '@/lib/entry-time';
import { detailOrder } from '@/lib/detail-sort';
const date = z.string().refine(validEntryDate);
const raw = z.string().trim().min(1).max(240);
const params = z
  .object({
    from: date,
    to: date,
    name: raw.optional(),
    view: z.enum(['prices', 'labels', 'index']).default('prices'),
  })
  .refine(p => p.from <= p.to, '结束日期不能早于开始日期');
const labelSchema = z
  .object({
    kind: z.enum(['product', 'merchant']),
    source: raw,
    label: raw,
    pack: z
      .object({ unit: z.enum(['kg', 'L', 'piece']), size: z.number().positive().max(1000000) })
      .nullable(),
  })
  .refine(v => v.kind === 'product' || !v.pack);
const labels = z
  .array(labelSchema)
  .min(1)
  .max(200)
  .refine(v => new Set(v.map(x => JSON.stringify([x.kind, x.source]))).size === v.length);

export async function setLabels(book: string, user: string, body: unknown) {
  const { changes } = z.object({ changes: labels }).parse(body);
  await db.query(
    `WITH updates AS (
    SELECT v->>'kind' kind,v->>'source' source,v->>'label' label,v->'pack'->>'unit' unit,(v->'pack'->>'size')::numeric size FROM jsonb_array_elements($3::jsonb) v
  ), cleared AS (
    DELETE FROM catalog_labels l USING updates u WHERE l.book_id=$1 AND l.user_id=$2 AND l.kind=u.kind AND l.source=u.source AND u.source=u.label AND u.unit IS NULL
  ) INSERT INTO catalog_labels(book_id,user_id,kind,source,label,unit,size)
    SELECT $1,$2,kind,source,label,unit,size FROM updates WHERE source<>label OR unit IS NOT NULL
    ON CONFLICT(book_id,user_id,kind,source) DO UPDATE SET label=excluded.label,unit=excluded.unit,size=excluded.size`,
    [book, user, JSON.stringify(changes)],
  );
  return { saved: changes.length };
}
export async function catalogLabels(book: string, user: string) {
  return (
    await db.query<CatalogLabel>(
      `SELECT kind,source,label,CASE WHEN unit IS NOT NULL THEN jsonb_build_object('unit',unit,'size',size) END pack FROM catalog_labels WHERE book_id=$1 AND user_id=$2`,
      [book, user],
    )
  ).rows;
}

export async function productPrices(book: string, user: string, query: URLSearchParams) {
  const { from, to, name, view } = params.parse(Object.fromEntries(query));
  const args = [book, from, to, user];
  const scope = `t.book_id=$1 AND t.date BETWEEN $2 AND $3 AND NOT t.deleted AND t.kind='expense'
    AND jsonb_array_length(t.line_items)>0 AND ${claimBookVisibility()}`;
  const items = `FROM transactions t CROSS JOIN LATERAL jsonb_array_elements(t.line_items) i
    LEFT JOIN catalog_labels l ON l.book_id=$1 AND l.user_id=$4 AND l.kind='product' AND l.source=i->>'name'
    WHERE ${scope} AND COALESCE(i->>'kind','item')='item' AND COALESCE((i->>'amount')::numeric,0)>=0 AND COALESCE(i->>'name','')<>''`;
  if (view === 'labels') {
    const { rows } = await db.query<CatalogLabel>(
      `WITH sources AS (
     SELECT DISTINCT 'product' AS kind,i->>'name' AS source ${items}
     UNION SELECT DISTINCT 'merchant',t.payee FROM transactions t WHERE ${scope} AND t.payee<>''
     UNION SELECT kind,source FROM catalog_labels WHERE book_id=$1 AND user_id=$4
   ) SELECT s.kind,s.source,coalesce(l.label,s.source) AS label,CASE WHEN l.unit IS NOT NULL THEN jsonb_build_object('unit',l.unit,'size',l.size) END pack
   FROM sources s LEFT JOIN catalog_labels l ON l.book_id=$1 AND l.user_id=$4 AND l.kind=s.kind AND l.source=s.source
   ORDER BY (l.source IS NOT NULL) DESC,s.source`,
      args,
    );
    return { rows };
  }
  if (view === 'index') {
    const { rows } = await db.query<{
      name: string;
      source: string;
      amount: number;
      quantity: number;
      month: string;
      pack: CatalogLabel['pack'];
    }>(
      `
     SELECT COALESCE(l.label,i->>'name') AS name,i->>'name' AS source,
      SUM((i->>'amount')::numeric)::float8 AS amount,SUM((i->>'quantity')::numeric)::float8 AS quantity,to_char(t.date,'YYYY-MM') AS month,
      CASE WHEN l.unit IS NOT NULL THEN jsonb_build_object('unit',l.unit,'size',l.size) END pack
     ${items} AND (i->>'amount')::numeric>0 AND (i->>'quantity')::numeric>0
     GROUP BY 1,2,5,6`,
      args,
    );
    const values = rows.map(row => {
      const { unit, size } = row.pack ?? productPack(row.source) ?? { unit: 'piece' as const, size: 1 };
      return { ...row, unit, quantity: row.quantity * size };
    });
    return { basket: comparableBasket(values) };
  }
  if (name) {
    const { rows } = await db.query<ProductOrder>(
      `SELECT t.id,to_char(t.date,'YYYY-MM-DD') AS date,t.payee,t.platform,t.amount::float8 AS amount,t.line_items
      FROM transactions t WHERE ${scope} AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(t.line_items) it
         LEFT JOIN catalog_labels l ON l.book_id=$1 AND l.user_id=$4 AND l.kind='product' AND l.source=it->>'name'
         WHERE coalesce(l.label,it->>'name')=$5
       ) ORDER BY ${detailOrder('date_desc', 'amount', 'id', true, 't.')}`,
      [...args, name],
    );
    return { rows: purchases(rows, name, await catalogLabels(book, user)) };
  }
  const { rows } = await db.query<ProductSummary>(
    `SELECT coalesce(l.label,i->>'name') AS name,array_agg(DISTINCT i->>'name') AS sources,count(DISTINCT t.id)::int AS count,
    to_char(max(t.date),'YYYY-MM-DD') AS latest,sum((i->>'amount')::numeric)::float8 AS total,
    count(*) FILTER (WHERE i->>'amount' IS NULL)::int AS missing
    ${items} GROUP BY 1 ORDER BY count DESC,latest DESC,name`,
    args,
  );
  return { rows };
}
