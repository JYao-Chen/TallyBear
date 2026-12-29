import { randomUUID } from 'node:crypto';
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate';
import { deployment } from '@/lib/deployment';
import { db } from './db';
import { Failure, type User } from './access';
import { receiptRoute } from './receipts';
import { balanceCentsSql } from './domain/stats/wallets';

const books = 'SELECT book_id FROM members WHERE user_id=$1';
const families = 'SELECT family_id FROM family_members WHERE user_id=$1';
const wallets = `SELECT id FROM accounts WHERE owner_id=$1 OR family_id IN (${families})`;
const entries = `SELECT id FROM transactions WHERE NOT deleted AND book_id IN (${books})`;
const activities = `SELECT id FROM activities WHERE (family_id IS NULL AND owner_id=$1) OR family_id IN (${families})`;
const linked = `SELECT r.* FROM transaction_receipts r JOIN transactions t ON t.id=r.transaction_id
 JOIN receipt_files f ON f.id=r.file_id WHERE t.id IN (${entries}) AND f.book_id=t.book_id AND NOT f.temporary`;
const receipts = `SELECT f.id,f.mime,f.name,f.created_at,f.book_id,f.movement_id,f.movement_purpose
 FROM receipt_files f WHERE NOT f.temporary AND (
 f.id IN (SELECT file_id FROM (${linked}) links)
 OR (f.user_id=$1 AND f.book_id IN (${books}) AND EXISTS(SELECT 1 FROM personal_entry_records p WHERE p.user_id=$1 AND p.invoice_file=f.id AND p.transaction_id IN (${entries})))
 OR (f.user_id=$1 AND EXISTS(SELECT 1 FROM family_movements v WHERE v.id=f.movement_id AND v.family_id IN (${families}) AND $1 IN(v.sender_id,v.recipient_id))))`;

// Each table is selected independently. No passwords, sessions, model settings,
// other people's private wallets, or raw model inputs go into a portable export.
const tables = {
  books: `SELECT b.id,b.name,b.kind,b.created_at,m.role FROM books b JOIN members m ON m.book_id=b.id WHERE m.user_id=$1`,
  wallets: `SELECT a.id,a.name,a.opening,a.type,a.archived,a.holder,a.institution,a.suffix,a.ownership,${balanceCentsSql} AS balance FROM accounts a WHERE a.id IN (${wallets})`,
  adjustments: `SELECT id,account_id,amount,effective_date,note FROM account_adjustments WHERE account_id IN (${wallets})`,
  categories: 'SELECT name,icon,position,archived FROM category_preferences WHERE user_id=$1 AND NOT deleted',
  rules: 'SELECT merchant,category,enabled FROM category_rules WHERE user_id=$1',
  transactions: `SELECT t.id,t.book_id,t.event_id,t.kind,t.amount,t.date,t.occurred_at,t.title,t.payee,t.product,t.category,t.note,
 t.external_id,t.order_id,t.platform,t.account_id,t.target_id,t.refund_of,t.scene,t.line_items,t.created_at,t.updated_at
 FROM transactions t WHERE t.book_id IN (${books}) AND NOT t.deleted ORDER BY t.date,t.id`,
  allocations: `SELECT * FROM expense_allocations WHERE transaction_id IN (${entries})`,
  documents: `SELECT book_id,transaction_id,favorite,asset,warranty_until,reimbursement,invoice,invoice_file,original_currency
 FROM personal_entry_records WHERE user_id=$1 AND transaction_id IN (${entries})`,
  products: `SELECT book_id,source,label,kind,size,unit FROM catalog_labels WHERE user_id=$1 AND book_id IN (${books})`,
  activities: `SELECT id,name,starts_on,ends_on,category,budget,archived,description FROM activities WHERE id IN (${activities})`,
  activity_entries: `SELECT DISTINCT e.activity_id,e.transaction_id FROM activity_entries e JOIN activities a ON a.id=e.activity_id
 WHERE (e.owner_id=$1 OR a.family_id IS NOT NULL) AND e.activity_id IN (${activities}) AND e.transaction_id IN (${entries})`,
  activity_plans: `SELECT activity_id,split,rule FROM activity_plans WHERE user_id=$1 AND activity_id IN (${activities})`,
  budgets: `SELECT * FROM budgets WHERE book_id IN (${books})`,
  periods: `SELECT * FROM budget_periods WHERE book_id IN (${books})`,
  schedules: `SELECT * FROM bill_schedules WHERE user_id=$1 AND book_id IN (${books})`,
  installments: `SELECT * FROM installment_plans WHERE account_id IN (${wallets})`,
  payments: `SELECT * FROM installment_payments WHERE plan_id IN (SELECT id FROM installment_plans WHERE account_id IN (${wallets}))`,
  credit_cycles: `SELECT * FROM credit_cycles WHERE account_id IN (${wallets})`,
  savings: `SELECT t.id,t.title,t.target,t.due_date,t.archived,s.amount AS my_amount FROM saving_targets t LEFT JOIN saving_shares s ON s.target_id=t.id AND s.user_id=$1 WHERE (t.owner_id=$1 AND family_id IS NULL) OR t.family_id IN (${families})`,
  movements: `SELECT v.id,v.kind,v.amount,v.date,v.status,v.expense_id,v.loan_id,
   CASE WHEN v.source_id IN (${wallets}) THEN v.source_id END AS source_id,
   CASE WHEN v.target_id IN (${wallets}) THEN v.target_id END AS target_id,
   d.title,d.note,d.platform,d.external_id FROM family_movements v LEFT JOIN family_movement_details d ON d.movement_id=v.id AND d.user_id=$1
   WHERE v.family_id IN (${families}) AND ($1 IN(v.sender_id,v.recipient_id) OR v.source_id IN (${wallets}) OR v.target_id IN (${wallets}))`,
  receipt_links: linked,
  receipts,
};

export async function requestExport(user: string, files: boolean) {
  const id = randomUUID();
  await db.query("INSERT INTO personal_exports(id,user_id,files,status) VALUES($1,$2,$3,'requested')", [
    id,
    user,
    files,
  ]);
  return { id };
}
type FileRow = { id: string; mime: string };
async function* archive(u: User, id: string, files: boolean) {
  let bytes = 0;
  const parts: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    bytes += chunk.length;
    if (bytes >= 0xffffffff) throw new Failure('ZIP 超出容量上限，请分开下载附件');
    parts.push(chunk);
  });
  const connection = await db.connect();
  let success = false,
    released = false,
    entries = 0,
    attachments = 0;
  const fileList: FileRow[] = [];
  try {
    await connection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const intro = new ZipPassThrough('manifest.json');
    zip.add(intro);
    intro.push(
      strToU8(
        JSON.stringify({
          application: 'TallyBear',
          version: 1,
          exportedAt: new Date(),
          currency: deployment().currency,
          amountUnit: 'minor',
          files,
          tables: Object.keys(tables),
        }),
      ),
      true,
    );
    yield* parts.splice(0);
    for (const [name, sql] of Object.entries(tables)) {
      await connection.query(
        'DECLARE records NO SCROLL CURSOR FOR SELECT row_to_json(item)::text AS line FROM (' + sql + ') item',
        [u.id],
      );
      const file = new ZipDeflate(name + '.json', { level: 3 });
      zip.add(file);
      file.push(strToU8('[\n'));
      let count = 0;
      for (;;) {
        const { rows } = await connection.query<{ line: string }>('FETCH FORWARD 256 FROM records');
        if (!rows.length) break;
        file.push(strToU8((count ? ',\n' : '') + rows.map(v => v.line).join(',\n')));
        if (files && name === 'receipts') for (const row of rows) fileList.push(JSON.parse(row.line));
        count += rows.length;
        yield* parts.splice(0);
      }
      file.push(strToU8('\n]\n'), true);
      if (name === 'transactions') entries = count;
      await connection.query('CLOSE records');
      yield* parts.splice(0);
    }
    await connection.query('COMMIT');
    connection.release();
    released = true;
    if (fileList.length > 65535 - Object.keys(tables).length - 1)
      throw new Failure('此批附件超出单个 ZIP 的文件数上限');
    for (const row of fileList) {
      // Use the same live authorization checks as the original image viewer.
      const response = await receiptRoute(
        new Request('http://localhost/api/receipts/' + row.id),
        ['receipts', row.id],
        u,
      );
      const ext = row.mime === 'image/png' ? 'png' : row.mime === 'image/jpeg' ? 'jpg' : 'webp';
      const file = new ZipPassThrough('receipts/' + row.id + '.' + ext);
      zip.add(file);
      file.push(new Uint8Array(await response.arrayBuffer()), true);
      attachments++;
      yield* parts.splice(0);
    }
    zip.end();
    yield* parts.splice(0);
    success = true;
  } finally {
    if (!released) {
      await connection.query('ROLLBACK').catch(() => {});
      connection.release();
    }
    await db.query(
      'UPDATE personal_exports SET status=$1,finished_at=now(),entries=$2,attachments=$3 WHERE id=$4',
      [success ? 'complete' : 'failed', entries, attachments, id],
    );
  }
}
export async function downloadExport(user: User, id: string) {
  const { rows } = await db.query(
    `UPDATE personal_exports SET status='running' WHERE user_id=$1 AND id=$2 AND status='requested'
   AND created_at>now()-interval '10 minutes' RETURNING files`,
    [user.id, id],
  );
  if (!rows.length) throw new Failure('下载链接已使用或过期，请重新导出', 404);
  const source = archive(user, id, rows[0].files);
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const next = await source.next();
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      } catch {
        controller.error(new Error('Export failed'));
      }
    },
    async cancel() {
      await source.return(undefined);
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Cache-Control': 'private, no-store',
      'Content-Disposition':
        'attachment; filename="TallyBear-' + new Date().toISOString().slice(0, 10) + '.zip"',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
