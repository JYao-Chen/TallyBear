import type { PoolClient } from 'pg';
import { db } from './db';
import type { Entry } from './ledger';

type Compared = Pick<Entry, 'category' | 'lineItems' | 'amount' | 'orderId'>;
export function compareReceipt(prediction: Compared, confirmed: Compared) {
  const products = (record: Compared) =>
    record.lineItems
      .map(item =>
        JSON.stringify([item.kind || 'item', item.name.trim(), item.quantity, item.unitPrice, item.amount]),
      )
      .sort()
      .join('\n');
  return {
    amount: prediction.amount === confirmed.amount,
    category: prediction.category ? prediction.category === confirmed.category : null,
    items:
      prediction.lineItems?.length || confirmed.lineItems?.length
        ? products(prediction) === products(confirmed)
        : null,
    order: prediction.orderId || confirmed.orderId ? prediction.orderId === confirmed.orderId : null,
  };
}
export async function recordRecognitionCheck(
  c: PoolClient,
  book: string,
  user: string,
  job: string,
  entry: Entry,
) {
  const before = (
    await c.query<{ draft: Compared }>(
      `SELECT draft FROM ai_jobs j CROSS JOIN LATERAL jsonb_array_elements(j.result->'entries') draft
   WHERE j.id=$1 AND j.user_id=$2 AND j.book_id=$3 AND j.kind='assistant' AND j.status='complete'
     AND draft->>'id'=$4 AND draft->>'recognitionJobId'=$1::uuid::text`,
      [job, user, book, entry.id],
    )
  ).rows[0]?.draft;
  if (!before) return;
  const score = compareReceipt(before, entry);
  await c.query(
    'INSERT INTO recognition_checks(transaction_id,user_id,amount,category,items,order_id) VALUES($1,$2,$3,$4,$5,$6)',
    [entry.id, user, score.amount, score.category, score.items, score.order],
  );
}

export async function recognitionChecks(user: string) {
  const { rows } = await db.query<{ field: string; sample: number; accepted: number }>(
    `
   SELECT field,count(value)::int sample,count(*) FILTER(WHERE value)::int accepted
   FROM recognition_checks c JOIN transactions t ON t.id=c.transaction_id AND NOT t.deleted JOIN members m ON m.book_id=t.book_id AND m.user_id=c.user_id
   CROSS JOIN LATERAL (VALUES('amount',c.amount),('category',c.category),('items',c.items),('order',c.order_id)) v(field,value)
   WHERE c.user_id=$1 GROUP BY field HAVING count(value)>0 ORDER BY field`,
    [user],
  );
  return rows;
}
