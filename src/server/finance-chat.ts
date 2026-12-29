import { viewSchema } from '@/lib/analysis-panels';
import { followQuerySchema } from '@/lib/finance-query';
import { mayReuseTurn } from '@/lib/chat-context';
import { confirmChatAction, actionOptions } from './chat-actions';
import { sanitizeProfileContext } from './personal-profile';
import { profileContextSchema } from '@/lib/personal-profile';
import { deployment } from '@/lib/deployment';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, transaction } from './db';
import { Failure, type User } from './access';
import { enqueue, watchJob } from './jobs';
const uuid = z.string().uuid();
export async function financeChat(
  book: string,
  u: User,
  method: string,
  body: any,
  params: URLSearchParams,
  signal: AbortSignal,
) {
  if (method === 'GET') {
    if (params.has('options')) return actionOptions(uuid.parse(params.get('options')), u);
    if (params.has('search')) {
      const term = z.string().trim().min(1).max(200).parse(params.get('search'));
      const matches = await db.query<{ id: string; turn: string }>(
        `
        SELECT DISTINCT ON(c.id) c.id, t.id AS turn
        FROM finance_conversations c JOIN finance_turns t ON t.conversation_id=c.id
        WHERE c.user_id=$1 AND (strpos(lower(t.question),lower($2))>0 OR strpos(lower(t.answer),lower($2))>0)
        ORDER BY c.id,t.created_at DESC,t.id`,
        [u.id, term],
      );
      return { matches: matches.rows };
    }
    const id = params.get('id');
    if (id) {
      uuid.parse(id);
      const c = (await db.query('SELECT * FROM finance_conversations WHERE id=$1 AND user_id=$2', [id, u.id]))
        .rows[0];
      if (!c) throw new Failure('对话不存在', 404);
      return {
        conversation: c,
        turns: (
          await db.query('SELECT * FROM finance_turns WHERE conversation_id=$1 ORDER BY created_at,id', [id])
        ).rows,
      };
    }
    return {
      conversations: (
        await db.query(
          'SELECT id,title,updated_at FROM finance_conversations WHERE user_id=$1 ORDER BY updated_at DESC',
          [u.id],
        )
      ).rows,
      reports: (
        await db.query('SELECT * FROM finance_reports WHERE user_id=$1 ORDER BY created_at DESC', [u.id])
      ).rows,
    };
  }
  body.language = deployment().language;
  const op = z
    .enum([
      'confirm_action',
      'cancel_action',
      'edit_action',
      'create',
      'rename',
      'delete',
      'send',
      'save_report',
      'save_view',
      'edit_report',
      'delete_report',
    ])
    .parse(body.operation);
  if (op === 'confirm_action' || op === 'cancel_action' || op === 'edit_action')
    return confirmChatAction(book, u, body);
  if (op === 'save_view') {
    const input = z
      .object({ id: uuid, chart: uuid, kind: z.enum(['turn', 'report']), view: viewSchema })
      .parse(body);
    // The client can store only presentation choices on an existing chart.
    // All evidence is re-read via authorized report routes when filters change.
    const target = input.kind === 'turn' ? 'finance_turns' : 'finance_reports';
    const access =
      input.kind === 'turn'
        ? "document.status='complete' AND document.conversation_id IN(SELECT id FROM finance_conversations WHERE user_id=$4)"
        : 'document.user_id=$4';
    const changed = await db.query(
      `UPDATE ${target} AS document
      SET artifacts=jsonb_set(document.artifacts,'{views}',coalesce(document.artifacts->'views','{}'::jsonb)||jsonb_build_object($1::text,$2::jsonb))
      WHERE document.id=$3 AND ${access} AND document.artifacts->'charts' @> jsonb_build_array(jsonb_build_object('id',$1::text))`,
      [input.chart, input.view, input.id, u.id],
    );
    if (!changed.rowCount) throw new Failure('图表不存在或当前无法保存', 404);
    return { ok: true };
  }
  if (op === 'create') {
    const id = randomUUID();
    await db.query('INSERT INTO finance_conversations(id,book_id,user_id,title) VALUES($1,$2,$3,$4)', [
      id,
      book,
      u.id,
      body.language === 'en' ? 'New conversation' : '新的财务对话',
    ]);
    return { id };
  }
  if (op === 'edit_report' || op === 'delete_report') {
    const b = z
      .object({
        id: uuid,
        version: z.number().int(),
        title: z.string().trim().min(1).max(100).optional(),
        content: z.string().max(80000).optional(),
      })
      .parse(body);
    const q =
      op === 'delete_report'
        ? await db.query('DELETE FROM finance_reports WHERE id=$1 AND user_id=$2 AND version=$3', [
            b.id,
            u.id,
            b.version,
          ])
        : await db.query(
            'UPDATE finance_reports SET title=COALESCE($4,title),content=COALESCE($5,content),version=version+1 WHERE id=$1 AND user_id=$2 AND version=$3',
            [b.id, u.id, b.version, b.title, b.content],
          );
    if (!q.rowCount) throw new Failure('报告已变化或不存在，请刷新', 409);
    return { ok: true };
  }
  if (op === 'save_report') {
    const turn = uuid.parse(body.turnId);
    const t = (
      await db.query(
        "SELECT t.* FROM finance_turns t JOIN finance_conversations c ON c.id=t.conversation_id WHERE t.id=$1 AND c.user_id=$2 AND t.status='complete'",
        [turn, u.id],
      )
    ).rows[0];
    if (!t) throw new Failure('请选择一条已完成的回答');
    const id = randomUUID(),
      title = z
        .string()
        .trim()
        .min(1)
        .max(100)
        .parse(body.title || t.question.slice(0, 60));
    await db.query(
      'INSERT INTO finance_reports(id,book_id,user_id,title,content,artifacts,model) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, book, u.id, title, t.answer, t.artifacts, t.model],
    );
    return { id };
  }
  const id = uuid.parse(body.id);
  const conversation = (
    await db.query('SELECT * FROM finance_conversations WHERE id=$1 AND user_id=$2', [id, u.id])
  ).rows[0];
  if (!conversation) throw new Failure('对话不存在', 404);
  if (op === 'delete') {
    await transaction(async c => {
      await c.query('SELECT id FROM finance_conversations WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, u.id]);
      if (
        (
          await c.query(
            "SELECT 1 FROM ai_jobs WHERE kind='chat' AND user_id=$2 AND payload->>'id'=$1 AND status IN ('queued','running')",
            [id, u.id],
          )
        ).rowCount
      )
        throw new Failure('请先取消这段对话的后台任务', 409);
      await c.query(
        "DELETE FROM ai_jobs WHERE kind='chat' AND user_id=$2 AND (payload->>'id'=$1 OR id IN(SELECT id FROM finance_turns WHERE conversation_id=$1::text::uuid))",
        [id, u.id],
      );
      await c.query('DELETE FROM finance_conversations WHERE id=$1 AND user_id=$2', [id, u.id]);
    });
    return { ok: true };
  }
  if (op === 'rename') {
    const title = z.string().trim().min(1).max(100).parse(body.title);
    await db.query('UPDATE finance_conversations SET title=$1,updated_at=now() WHERE id=$2', [title, id]);
    return { ok: true };
  }
  const b = z
    .object({
      profileContext: profileContextSchema.optional(),
      focus: followQuerySchema.optional(),
      analysisBooks: z.array(uuid).min(1).optional(),
      includePrior: z.boolean().default(true),
      actionId: uuid.optional(),
      deviceTime: z.string().max(30).optional(),
      useHistory: z.boolean().default(false),
      thinking: z.boolean().default(false),
      language: z.enum(['en', 'zh-CN']).default('zh-CN'),
      requestId: uuid,
      text: z.string().max(12000),
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      images: z
        .array(
          z
            .string()
            .regex(/^(data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+|\/api\/receipts\/[0-9a-f-]{36})$/),
        )
        .default([]),
    })
    .parse(body);
  if (!b.text.trim() && !b.images.length) throw new Failure('请输入问题或添加账单图片');
  const restricted = b.analysisBooks !== undefined;
  const permitted = (
    await db.query<{ book_id: string }>('SELECT book_id FROM members WHERE user_id=$1 ORDER BY book_id', [
      u.id,
    ])
  ).rows.map(r => r.book_id);
  b.analysisBooks = restricted ? [...new Set(b.analysisBooks)] : permitted;
  if (!b.analysisBooks.length || b.analysisBooks.some(id => !permitted.includes(id)))
    throw new Failure('所选账本权限已变化，请重新选择', 403);
  if (restricted && b.images.length) throw new Failure('限定账本时仅支持只读分析，请先移除图片');
  if (
    b.focus?.filters.bookIds?.some(id => !b.analysisBooks!.includes(id)) ||
    (restricted && b.focus && b.focus.filters.scope !== 'books')
  )
    throw new Failure('超出本次分析范围', 403);
  b.useHistory = b.useHistory && !restricted;
  b.profileContext = b.useHistory ? await sanitizeProfileContext(u.id, b.profileContext) : undefined;
  await transaction(async c => {
    if (
      !(
        await c.query('SELECT id FROM finance_conversations WHERE id=$1 AND user_id=$2 FOR UPDATE', [
          id,
          u.id,
        ])
      ).rowCount
    )
      throw new Failure('对话不存在', 404);
    if (
      (
        await c.query(
          "SELECT 1 FROM ai_jobs WHERE kind='chat' AND payload->>'id'=$1 AND status IN ('queued','running')",
          [id],
        )
      ).rowCount
    )
      throw new Failure('这段对话仍在后台处理，可到后台任务查看或取消', 409);
    const previous =
      (
        await c.query(
          'SELECT artifacts FROM finance_turns WHERE conversation_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',
          [id],
        )
      ).rows[0]?.artifacts || {};
    const carry =
      b.includePrior && !restricted && mayReuseTurn({ artifacts: previous }, b.analysisBooks!, false);
    const previousActions = carry ? previous.actions || [] : [];
    if (b.actionId && !previousActions.some((a: any) => a.id === b.actionId && a.status === 'pending'))
      throw new Failure('这项操作已处理，请刷新对话', 409);
    await c.query('INSERT INTO finance_turns(id,conversation_id,question,artifacts) VALUES($1,$2,$3,$4)', [
      b.requestId,
      id,
      b.text || (b.language === 'en' ? 'Please read the attached receipts' : '请识别附图账单'),
      {
        restricted,
        includePrior: b.includePrior,
        analysisBooks: (
          await c.query('SELECT id,name FROM books WHERE id=ANY($1::uuid[])', [b.analysisBooks])
        ).rows,
        charts: [],
        tools: [],
        drafts: [],
        actions: previousActions,
        images: b.images,
      },
    ]);
    await c.query(
      'UPDATE finance_conversations SET title=CASE WHEN title=$1 THEN $2 ELSE title END,updated_at=now() WHERE id=$3',
      [
        b.language === 'en' ? 'New conversation' : '新的财务对话',
        (b.text || (b.language === 'en' ? 'Receipt recognition' : '图片账单识别')).slice(0, 60),
        id,
      ],
    );
    await enqueue(
      u,
      book,
      'chat',
      { ...b, id, restricted, previousActions, previousImages: carry ? previous.images || [] : [] },
      b.requestId,
      c,
    );
  });
  return body.background === true ? { jobId: b.requestId } : watchJob(b.requestId, signal);
}
