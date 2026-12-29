import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { db, transaction } from './db';
import { compressReceipt } from './receipt-compression';
import { Failure, member, type User } from './access';
export const receiptDirectory = () =>
  process.env.RECEIPT_DIR || path.resolve(process.cwd(), '../data/receipts');
async function readReceiptFile(id: string) {
  try {
    return await readFile(path.join(receiptDirectory(), id));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      throw new Failure('临时图片已过期或未恢复，请重新上传', 410);
    throw e;
  }
}
export function receiptId(s: string) {
  return /^\/api\/receipts\/([0-9a-f-]{36})$/.exec(s)?.[1];
}
export async function receiptRoute(req: Request, parts: string[], u: User) {
  if (req.method === 'POST') {
    const params = new URL(req.url).searchParams,
      book = params.get('book') || '',
      movement = params.get('movement');
    if (movement) {
      if (
        !(
          await db.query(
            'SELECT 1 FROM family_movements v JOIN family_members m ON m.family_id=v.family_id AND m.user_id=$2 WHERE v.id=$1 AND (v.sender_id=$2 OR v.recipient_id=$2)',
            [movement, u.id],
          )
        ).rowCount
      )
        throw new Failure('无权为此往来添加附件', 403);
    } else await member(book, u, true);
    if (!req.body) throw new Failure('请选择图片');
    const id = randomUUID(),
      file = path.join(receiptDirectory(), id),
      incoming = file + '.upload';
    await mkdir(receiptDirectory(), { recursive: true });
    try {
      await pipeline(Readable.fromWeb(req.body as any), createWriteStream(incoming, { flags: 'wx' }));
      const compressed = await compressReceipt(
        incoming,
        file,
        new URL(req.url).searchParams.get('purpose') === 'photo',
      );
      const name = decodeURIComponent(req.headers.get('x-file-name') || '小票').slice(0, 500);
      await db.query(
        'INSERT INTO receipt_files(id,book_id,user_id,name,mime,temporary,movement_id,movement_purpose) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          movement ? null : book,
          u.id,
          name,
          compressed.mime,
          !movement,
          movement,
          movement ? (params.get('purpose') === 'photo' ? 'photo' : 'receipt') : null,
        ],
      );
      return Response.json({ name, data: '/api/receipts/' + id, ...compressed });
    } catch (e) {
      await unlink(file).catch(() => {});
      throw e;
    } finally {
      await unlink(incoming).catch(() => {});
    }
  }
  if (req.method !== 'GET') throw new Failure('操作不存在', 404);
  const id = parts[1];
  if (!/^[0-9a-f-]{36}$/.test(id || '')) throw new Failure('附件不存在', 404);
  const row = (await db.query('SELECT * FROM receipt_files WHERE id=$1', [id])).rows[0];
  if (!row) throw new Failure('附件不存在', 404);
  if (row.movement_id) {
    if (
      row.user_id !== u.id ||
      !(
        await db.query(
          'SELECT 1 FROM family_movements v JOIN family_members m ON m.family_id=v.family_id AND m.user_id=$2 WHERE v.id=$1 AND (v.sender_id=$2 OR v.recipient_id=$2)',
          [row.movement_id, u.id],
        )
      ).rowCount
    )
      throw new Failure('无权查看此附件', 403);
  } else {
    const claim = new URL(req.url).searchParams.get('claim');
    const access = await db.query(
      `SELECT 1 WHERE
  EXISTS(SELECT 1 FROM members m WHERE m.book_id=$3 AND m.user_id=$2 AND ($4::uuid=$2 OR EXISTS(SELECT 1 FROM transaction_receipts r JOIN transactions t ON t.id=r.transaction_id WHERE r.file_id=$1 AND t.book_id=$3 AND NOT t.deleted)))
  OR ($3::uuid IS NULL AND $4::uuid=$2)
  OR EXISTS(SELECT 1 FROM transaction_receipts r JOIN expense_claim_links l ON l.source_id=r.transaction_id AND l.active JOIN expense_claims ec ON ec.id=l.claim_id AND ec.status='accepted' JOIN transactions t ON t.id=l.target_id AND NOT t.deleted JOIN members m ON m.book_id=t.book_id AND m.user_id=$2 WHERE r.file_id=$1)
  OR EXISTS(SELECT 1 FROM transaction_receipts r JOIN expense_claims ec ON ec.source_id=r.transaction_id WHERE r.file_id=$1 AND ec.id=$5::uuid AND $2 IN(ec.sender_id,ec.recipient_id) AND ec.status IN ('pending','accepted') AND EXISTS(SELECT 1 FROM family_members a JOIN family_members b ON b.family_id=a.family_id WHERE a.user_id=ec.sender_id AND b.user_id=ec.recipient_id))`,
      [id, u.id, row.book_id, row.user_id, claim && /^[0-9a-f-]{36}$/.test(claim) ? claim : null],
    );
    if (!access.rowCount) throw new Failure('无权查看此附件', 403);
  }
  const thumbnail = new URL(req.url).searchParams.get('preview') === '1';
  const bytes = await readReceiptFile(id);
  const image = thumbnail
    ? await sharp(bytes, { limitInputPixels: 60000000 })
        .resize({ width: 400, height: 520, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer()
    : bytes;
  return new Response(new Uint8Array(image), {
    headers: {
      'Content-Type': thumbnail ? 'image/webp' : row.mime,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
// A queued job can outlive membership or an attachment link. Recheck
// access when loading the bytes as well as at enqueue time.
const readableInBook = `f.id=$1 AND f.book_id=$2 AND f.movement_id IS NULL
  AND EXISTS(SELECT 1 FROM members WHERE book_id=$2 AND user_id=$3)
  AND (f.user_id=$3 OR EXISTS(
    SELECT 1 FROM transaction_receipts r JOIN transactions t ON t.id=r.transaction_id
    WHERE r.file_id=f.id AND t.book_id=$2 AND NOT t.deleted
  ))`;
export async function linkReceipts(
  c: PoolClient,
  book: string,
  user: string,
  entry: string,
  ids: string[] = [],
  retain = false,
  purpose = 'receipt',
) {
  if (!retain) return;
  for (const id of new Set(ids)) {
    const valid = await c.query(`SELECT 1 FROM receipt_files f WHERE ${readableInBook} FOR UPDATE OF f`, [
      id,
      book,
      user,
    ]);
    if (!valid.rowCount) throw new Failure('小票附件不存在或没有访问权限', 403);
    await c.query(
      'INSERT INTO transaction_receipts(transaction_id,file_id,purpose) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [entry, id, purpose],
    );
    await c.query('UPDATE receipt_files SET temporary=false WHERE id=$1', [id]);
  }
}
export async function resolveReceipt(s: string, book: string, user: string | undefined) {
  const id = receiptId(s);
  if (!id) return s;
  const row = (await db.query(`SELECT f.mime FROM receipt_files f WHERE ${readableInBook}`, [id, book, user]))
    .rows[0];
  if (!row) throw new Failure('小票附件不存在', 404);
  return 'data:' + row.mime + ';base64,' + (await readReceiptFile(id)).toString('base64');
}
export async function authorizeImages(images: string[], book: string, user: string) {
  for (const s of images) {
    const id = receiptId(s);
    if (!id) continue;
    const r = await db.query(`SELECT 1 FROM receipt_files f WHERE ${readableInBook}`, [id, book, user]);
    if (!r.rowCount) throw new Failure('无权使用这张小票', 403);
  }
}

// Temporary uploads are useful for review/retry for seven days. Running and
// queued jobs keep their inputs until they finish, even after that window.
export async function cleanupReceipts() {
  return transaction(async c => {
    const rows = (
      await c.query(`SELECT f.id FROM receipt_files f LEFT JOIN data_preferences pref ON pref.user_id=f.user_id
   WHERE f.temporary AND f.created_at < now()-coalesce(pref.temporary_days,7)*interval '1 day'
   AND NOT EXISTS(SELECT 1 FROM entry_drafts d WHERE d.user_id=f.user_id AND d.book_id=f.book_id AND d.value::text LIKE '%'||f.id::text||'%')
   AND NOT EXISTS(SELECT 1 FROM personal_entry_records r WHERE r.invoice_file=f.id)
   AND NOT EXISTS(SELECT 1 FROM transaction_receipts r WHERE r.file_id=f.id)
   AND NOT EXISTS(SELECT 1 FROM ai_jobs j WHERE j.status IN ('queued','running') AND j.payload::text LIKE '%'||f.id::text||'%')
   ORDER BY f.created_at LIMIT 100 FOR UPDATE OF f SKIP LOCKED`)
    ).rows;
    for (const row of rows) {
      try {
        await unlink(path.join(receiptDirectory(), row.id));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      await c.query('DELETE FROM receipt_files WHERE id=$1', [row.id]);
    }
    return rows.length;
  });
}
