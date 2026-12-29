import { recognitionChecks } from './recognition-checks';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { db, transaction } from './db';
import { Failure, type User } from './access';

const preferences = z.object({
  temporaryDays: z.union([z.literal(1), z.literal(7), z.literal(30)]),
  materialDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]).nullable(),
  conversationDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable(),
  keepVouchers: z.boolean(),
});
export type DataPreferences = z.infer<typeof preferences>;
const defaults: DataPreferences = {
  temporaryDays: 7,
  materialDays: null,
  conversationDays: null,
  keepVouchers: false,
};
export async function dataPreferences(user: string) {
  const row = (
    await db.query<DataPreferences>(
      `SELECT temporary_days AS "temporaryDays",material_days AS "materialDays",
 conversation_days AS "conversationDays",keep_vouchers AS "keepVouchers" FROM data_preferences WHERE user_id=$1`,
      [user],
    )
  ).rows[0];
  return row || defaults;
}
export async function changeDataPreferences(user: string, body: unknown) {
  const change = preferences.extend({ confirmed: z.boolean().default(false) }).parse(body);
  if (!change.confirmed) throw new Failure('请先确认数据保留期限');
  await db.query(
    `INSERT INTO data_preferences(user_id,temporary_days,material_days,conversation_days,keep_vouchers)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET
    temporary_days=excluded.temporary_days,material_days=excluded.material_days,
    conversation_days=excluded.conversation_days,keep_vouchers=excluded.keep_vouchers`,
    [user, change.temporaryDays, change.materialDays, change.conversationDays, change.keepVouchers],
  );
  return dataPreferences(user);
}

// Inspect only completed backup directories. Never read or serve the configuration or database dump.
export async function backupStatus(root: string) {
  const folder = path.join(root, 'backups/daily');
  const listing = await readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'EACCES') return null;
    throw error;
  });
  if (!listing) return null;
  return Promise.all(
    listing
      .filter(item => item.isDirectory() && /^20\d{6}-\d{6}$/.test(item.name))
      .map(item => item.name)
      .sort()
      .reverse()
      .slice(0, 5)
      .map(async name => {
        const [dump, vouchers] = await Promise.all(
          ['database.dump', 'receipts.tar.gz'].map(file =>
            stat(path.join(folder, name, file)).catch(() => null),
          ),
        );
        return { time: name, complete: !!(dump?.size && vouchers?.size) };
      }),
  );
}

export async function dataCenter(u: User, offset: number) {
  const cwd = process.cwd();
  const root = path.basename(path.dirname(cwd)) === 'releases' ? path.resolve(cwd, '../..') : cwd;
  const [prefs, backups, exports, logs, counts, checks] = await Promise.all([
    dataPreferences(u.id),
    u.admin ? backupStatus(root) : undefined,
    db.query(
      `SELECT id,CASE WHEN status='requested' AND created_at<now()-interval '10 minutes' THEN 'failed' ELSE status END status,files,created_at,finished_at,entries,attachments FROM personal_exports WHERE user_id=$1 ORDER BY created_at DESC LIMIT 8`,
      [u.id],
    ),
    db.query(
      `SELECT l.id,l.operation,l.occurred_at,l.entity_id,a.name AS actor,b.name AS book
     FROM operation_log l LEFT JOIN users a ON a.id=l.actor_id LEFT JOIN books b ON b.id=l.book_id
     LEFT JOIN members m ON m.book_id=l.book_id AND m.user_id=$1
     WHERE (l.actor_id=$1 AND (l.book_id IS NULL OR m.user_id IS NOT NULL)) OR m.role='owner'
     ORDER BY l.id DESC LIMIT 21 OFFSET $2`,
      [u.id, offset],
    ),
    db.query(
      `SELECT
      (SELECT count(*)::int FROM members WHERE user_id=$1) books,
      (SELECT count(*)::int FROM transactions t JOIN members m ON m.book_id=t.book_id AND m.user_id=$1 WHERE NOT t.deleted) entries,
      (SELECT count(*)::int FROM receipt_files f WHERE f.user_id=$1 AND temporary) temporary,
      (SELECT count(*)::int FROM finance_conversations WHERE user_id=$1) chats`,
      [u.id],
    ),
    recognitionChecks(u.id),
  ]);
  return {
    prefs,
    checks,
    backups,
    exports: exports.rows,
    events: logs.rows.slice(0, 20),
    more: logs.rows.length > 20,
    counts: counts.rows[0],
  };
}

// Explicit opt-in only. Retain saved reports and ledger evidence, and never
// clean active jobs or conversations whose current turn is still running.
export async function expireUserHistory() {
  return transaction(async c => {
    const expired =
      await c.query(`SELECT f.id FROM finance_conversations f JOIN data_preferences p ON p.user_id=f.user_id
    WHERE p.conversation_days IS NOT NULL AND f.updated_at<now()-p.conversation_days*interval '1 day'
    AND NOT EXISTS(SELECT 1 FROM ai_jobs j WHERE j.kind='chat' AND j.payload->>'id'=f.id::text AND j.status IN ('queued','running'))
    ORDER BY f.updated_at LIMIT 50 FOR UPDATE OF f SKIP LOCKED`);
    if (expired.rowCount) {
      const ids = expired.rows.map(row => row.id);
      await c.query(
        "DELETE FROM ai_jobs WHERE kind='chat' AND (payload->>'id'=ANY($1::text[]) OR id IN(SELECT id FROM finance_turns WHERE conversation_id=ANY($1::text[]::uuid[]))) AND status NOT IN ('queued','running')",
        [ids],
      );
      await c.query('DELETE FROM finance_conversations WHERE id=ANY($1::uuid[])', [ids]);
    }
    const materials = await c.query(`DELETE FROM ai_jobs WHERE id IN (
     SELECT j.id FROM ai_jobs j JOIN data_preferences p ON p.user_id=j.user_id WHERE j.kind='assistant'
       AND j.status IN ('complete','cancelled','error') AND p.material_days IS NOT NULL
       AND j.finished_at<now()-p.material_days*interval '1 day'
       ORDER BY j.finished_at LIMIT 100 FOR UPDATE OF j SKIP LOCKED)`);
    return { chats: expired.rowCount, materials: materials.rowCount };
  });
}
