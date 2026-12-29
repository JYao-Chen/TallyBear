import { spendingBucket, patternSql } from './domain/stats/patterns';
import {
  consumptionRows,
  claimRecipient,
  publicPageRow,
  signedCategoryAmount,
} from './domain/stats/projection';
import { categoryPartsSql } from './item-category-sql';
import { claimBookVisibility } from './claim-visibility';
import { detailOrder, detailSorts } from '@/lib/detail-sort';
import { unifiedExpenseSource } from './unified-expenses';
import { attachWalletBalances } from './wallet-history';
import { movementReportSource, personalMovementReportSource } from './movement-report';
import { deployment } from '@/lib/deployment';
import { translate, type Language } from '@/lib/i18n';
import { textMatch } from './search-match';
import { accountLabel } from '@/lib/accounts';
import { z } from 'zod';
import { walletFunds } from './wallet-funds';
import { db, transaction } from './db';
import { Failure } from './access';
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(s => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s, '日期无效');
export function reportFilter(
  book: string | string[],
  params: URLSearchParams,
  consumption = true,
  useClassification = false,
) {
  const input = z
    .object({
      from: date,
      to: date,
      sort: z.enum(detailSorts).default('date_desc'),
      kind: z.enum(['all', 'expense', 'income', 'refund', 'transfer', 'net_expense', 'none']).default('all'),
      account: z.union([z.literal('all'), z.string().uuid()]).default('all'),
      activity: z.string().uuid().optional(),
      creator: z.string().uuid().optional(),
      category: z.string().max(60).default(''),
      q: z.string().trim().max(200).default(''),
      payee: z.string().max(120).default(''),
      product: z.string().max(160).default(''),
      platform: z.string().max(120).default(''),
      orderId: z.string().max(160).default(''),
      externalId: z.string().max(160).default(''),
      min: z.coerce.number().int().nonnegative().optional(),
      max: z.coerce.number().int().nonnegative().optional(),
      mode: z.enum(['contains', 'exact']).default('contains'),
      profile: z.literal('spending').optional(),
      compact: z.literal('1').optional(),
      offset: z.coerce.number().int().min(0).default(0),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    })
    .parse(Object.fromEntries(params));
  if (input.to < input.from) throw new Failure('结束日期不能早于开始日期');
  if (input.min !== undefined && input.max !== undefined && input.min > input.max)
    throw new Failure('最高金额不能低于最低金额');
  const values: unknown[] = [Array.isArray(book) ? book : [book], input.from, input.to];
  let where = 't.book_id=ANY($1::uuid[])' + ' AND NOT t.deleted AND t.date BETWEEN $2::date AND $3::date';
  if (consumption) where += ' AND ' + claimBookVisibility();
  if (input.kind === 'net_expense') where += " AND t.kind IN ('expense','refund')";
  else if (input.kind !== 'all') {
    values.push(input.kind);
    where += ' AND t.kind=$' + values.length;
  }
  if (params.get('unlinked') === 'yes') where += " AND t.kind='refund' AND t.refund_of IS NULL";
  if (input.account !== 'all') {
    values.push(input.account);
    where += ' AND (t.account_id=$' + values.length + ' OR t.target_id=$' + values.length + ')';
  }
  if (input.activity) {
    values.push(input.activity);
    where +=
      ' AND EXISTS(SELECT 1 FROM activity_entries ae WHERE ae.transaction_id=t.id AND ae.activity_id=$' +
      values.length +
      ')';
  }
  let categoryPredicate = 'TRUE';
  const categories = [
    ...new Set(z.array(z.string().max(60)).parse(params.getAll('category')).filter(Boolean)),
  ];
  if (categories.length) {
    values.push(categories);
    categoryPredicate = "(p->>'category')=ANY($" + values.length + '::text[])';
    where += ` AND EXISTS(SELECT 1 FROM jsonb_array_elements(${categoryPartsSql()}) p WHERE ${categoryPredicate})`;
  }
  if (params.has('groupField')) {
    const field = z
      .enum(['category', 'payee', 'product', 'account', 'platform'])
      .parse(params.get('groupField'));
    const value = z
      .string()
      .max(200)
      .parse(params.get('groupValue') ?? '');
    values.push(value);
    if (field === 'category') {
      categoryPredicate += ` AND (p->>'category')=$${values.length}`;
      where += ` AND EXISTS(SELECT 1 FROM jsonb_array_elements(${categoryPartsSql()}) p WHERE ${categoryPredicate})`;
    } else where += ` AND COALESCE(${field === 'account' ? 'a.name' : 't.' + field},'')=$${values.length}`;
  }
  if (params.has('bucket')) {
    const field = z.enum(['hour', 'week', 'fixed', 'habit']).parse(params.get('bucket'));
    const name = z.string().max(25).parse(params.get('bucketName'));
    values.push(name);
    const period =
      useClassification && params.get('basis') !== 'cashflow' && params.get('scope') !== 'personal_wallet';
    where += ` AND t.kind='expense' AND (${spendingBucket(field, 't', period)})=$${values.length}`;
  }
  if (input.creator) {
    values.push(input.creator);
    where += ' AND t.created_by=$' + values.length;
  }
  for (const field of ['payee', 'product', 'platform'] as const) {
    if (input[field]) {
      values.push(input[field]);
      const fields =
        field === 'product'
          ? "ARRAY[t.product]||ARRAY(SELECT i->>'name' FROM jsonb_array_elements(t.line_items) i)"
          : `ARRAY[t.${field}]`;
      where += ' AND ' + textMatch(fields, '$' + values.length, input.mode);
    }
  }
  for (const field of ['orderId', 'externalId'] as const) {
    if (input[field]) {
      values.push(input[field]);
      where += ` AND t.${field === 'orderId' ? 'order_id' : 'external_id'}=$${values.length}`;
    }
  }
  for (const field of ['min', 'max'] as const) {
    if (input[field] !== undefined) {
      values.push(input[field]);
      const amount =
        categoryPredicate === 'TRUE'
          ? 't.amount'
          : useClassification
            ? 'classification.matched_amount'
            : `(SELECT sum((p->>'amount')::numeric) FROM jsonb_array_elements(${categoryPartsSql()}) p WHERE ${categoryPredicate})`;
      where += ` AND ${amount}${field === 'min' ? '>=' : '<='}$${values.length}`;
    }
  }
  if (input.q) {
    values.push(input.q);
    where +=
      ' AND ' +
      textMatch(
        "ARRAY[t.title,t.scene->>'origin',t.scene->>'destination',t.scene->>'branch',t.payee,t.product,t.note,t.category,t.platform,a.name,t.order_id,t.external_id]||ARRAY(SELECT i->>'name' FROM jsonb_array_elements(t.line_items) i)",
        '$' + values.length,
        input.mode,
      );
  }
  if (params.get('view') === 'expenses') where += " AND t.kind<>'transfer'";
  return { input, values, where, categoryPredicate };
}
const projection =
  "t.family_movement_id,t.movement_family_id,t.movement_status,t.book_id,b.name AS book_name,t.scene,t.title,t.id,t.event_id,t.account_id,t.target_id,t.kind,t.amount::bigint AS amount,t.date,t.payee,t.category,t.note,t.external_id,t.created_at,t.updated_at,t.version,t.verification_reason,t.line_items,t.product,t.platform,t.order_id,t.occurred_at,t.refund_of,a.name AS account_name,a.type AS account_type,a.holder AS account_holder,a.institution AS account_institution,a.suffix AS account_suffix,a.ownership AS account_ownership,(SELECT json_build_object('name',dest.name,'type',dest.type,'holder',dest.holder,'institution',dest.institution,'suffix',dest.suffix,'ownership',dest.ownership) FROM accounts dest WHERE dest.id=t.target_id) AS target_account,(SELECT name FROM accounts dest WHERE dest.id=t.target_id) AS target_name,u.name AS creator_name" +
  `,(SELECT u.name FROM expense_claims ec JOIN users u ON u.id=ec.sender_id WHERE ec.event_id=COALESCE(t.event_id,t.id) AND ec.status='accepted' LIMIT 1) AS claim_sender_name,(SELECT u.name FROM expense_claims ec JOIN users u ON u.id=ec.recipient_id WHERE ec.event_id=COALESCE(t.event_id,t.id) AND ec.status='accepted' LIMIT 1) AS claim_recipient_name`;
const joins =
  'ledger_source t JOIN books b ON b.id=t.book_id LEFT JOIN accounts a ON a.id=t.account_id JOIN users u ON u.id=t.created_by';
async function personalWalletFilter(user: string, params: URLSearchParams) {
  const books = (
    await db.query(
      'SELECT b.id FROM books b JOIN members m ON m.book_id=b.id WHERE m.user_id=$1 ORDER BY b.id',
      [user],
    )
  ).rows.map(r => r.id);
  const filter = reportFilter(books, params, false, true);
  filter.values.push(user);
  const userArg = '$' + filter.values.length;
  filter.where += ` AND (a.owner_id=${userArg} OR (t.kind='transfer' AND EXISTS(SELECT 1 FROM accounts dest WHERE dest.id=t.target_id AND dest.owner_id=${userArg})))`;
  return filter;
}
async function reportResult(
  { input, values, where, categoryPredicate }: ReturnType<typeof reportFilter>,
  source = movementReportSource,
  user?: string,
  unified = true,
  owner?: string,
) {
  const costs = unified
    ? await unifiedExpenseSource(values[0] as string[], input.from, input.to, values, source)
    : null;
  if (costs) source = costs.source;
  const fields = costs
    ? projection +
      ',t.cost_project_id,t.cost_period_end,t.cost_row_key,t.cost_basis_amount,t.cost_basis_start,t.cost_basis_end,t.actual_amount'
    : projection;
  const rows = consumptionRows({ fields, joins, where, categoryPredicate, period: !!costs, owner });
  values.push(input.limit, input.offset);
  // The records page needs daily totals but not all merchant/product groups.
  const groups = input.compact
    ? ''
    : `,'groups',(SELECT COALESCE(json_agg(g),'[]'::json) FROM (SELECT dimension,name,sum(CASE WHEN kind='income' THEN matched_amount ELSE 0 END)::bigint AS income,sum(CASE WHEN kind='expense' THEN matched_amount WHEN kind='refund' THEN -matched_amount ELSE 0 END)::bigint AS expense,
  count(*) FILTER(WHERE kind='expense')::int AS purchases,
  COALESCE(sum(matched_amount) FILTER(WHERE kind='expense'),0)::bigint AS gross
  FROM filtered CROSS JOIN LATERAL (VALUES ('payee',payee),('product',product),('account',COALESCE(account_name,'')),('platform',platform)) v(dimension,name) GROUP BY dimension,name UNION ALL SELECT 'category',p->>'category',sum(CASE WHEN kind='income' THEN (p->>'amount')::numeric ELSE 0 END)::bigint,sum(CASE WHEN kind='expense' THEN 1 WHEN kind='refund' THEN -1 ELSE 0 END*(p->>'amount')::numeric)::bigint,
  count(*) FILTER(WHERE kind='expense')::int,
  COALESCE(sum((p->>'amount')::numeric) FILTER(WHERE kind='expense'),0)::bigint
  FROM filtered CROSS JOIN LATERAL jsonb_array_elements(category_parts) p GROUP BY 2 ORDER BY dimension,expense DESC,name) g)`;
  const sql = `${source}, filtered AS MATERIALIZED (${rows}), page AS (SELECT * FROM filtered ORDER BY ${detailOrder(input.sort, 'matched_amount', 'id', true, '', !!costs)}${costs ? ',cost_row_key' : ''} LIMIT $${values.length - 1} OFFSET $${values.length}), categories AS (SELECT p->>'category' AS name,sum(${signedCategoryAmount})::bigint AS value FROM filtered CROSS JOIN LATERAL jsonb_array_elements(category_parts) p WHERE kind IN ('expense','refund') GROUP BY 1), daily_entries AS (SELECT f.kind,d.day::date AS date,${costs ? "CASE WHEN f.cost_row_key IS NOT NULL THEN (SELECT sum(floor((p->>'basis_amount')::numeric/(f.cost_basis_end-f.cost_basis_start))+CASE WHEN d.day::date-f.cost_basis_start<mod((p->>'basis_amount')::numeric,(f.cost_basis_end-f.cost_basis_start)::numeric) THEN 1 ELSE 0 END) FROM jsonb_array_elements(f.category_parts) p) ELSE f.matched_amount END" : 'f.matched_amount'} AS amount FROM filtered f CROSS JOIN LATERAL generate_series(f.date::timestamp,${costs ? 'COALESCE(f.cost_period_end-1,f.date)::timestamp' : 'f.date::timestamp'},interval '1 day') d(day)), daily AS (SELECT to_char(date,'YYYY-MM-DD') AS date,count(*)::int AS count,COALESCE(sum(amount) FILTER(WHERE kind='income'),0)::bigint AS income,COALESCE(sum(CASE WHEN kind='refund' THEN -amount ELSE amount END) FILTER(WHERE kind IN ('expense','refund')),0)::bigint AS expense FROM daily_entries GROUP BY date) SELECT json_build_object(${input.profile ? patternSql(!!costs) : ''}'accountingScope',(SELECT CASE WHEN personal THEN 'personal' ELSE 'consolidated' END FROM personal_scope),'rows',(SELECT COALESCE(json_agg(${publicPageRow}),'[]'::json) FROM page),'totals',(SELECT json_build_object('count',count(*),'income',COALESCE(sum(matched_amount) FILTER(WHERE kind='income'),0),'expense',COALESCE(sum(matched_amount) FILTER(WHERE kind='expense'),0),'refund',COALESCE(sum(matched_amount) FILTER(WHERE kind='refund'),0)) FROM filtered),'categories',(SELECT COALESCE(json_agg(categories ORDER BY value DESC),'[]'::json) FROM categories),'daily',(SELECT COALESCE(json_agg(daily ORDER BY date),'[]'::json) FROM daily)${groups}) AS result`;
  // PostgreSQL overestimates the JSON and day expansions. Compiling this
  // interactive aggregate takes longer than executing it for a full month.
  const result = await transaction(async c => {
    const {
      rows: [previous],
    } = await c.query('SHOW jit');
    await c.query('SET LOCAL jit = off');
    const aggregate = await c.query(sql, values);
    await c.query("SELECT set_config('jit',$1,true)", [previous.jit]);
    return aggregate;
  });

  const data = result.rows[0].result;
  if (costs) {
    data.basis = 'period_expense';
    data.excludedCosts = costs.excluded;
    data.rows = data.rows.map((r: any) => ({
      ...r,
      source_transaction_id: r.cost_row_key?.startsWith('legacy:') ? r.id : undefined,
      source_schedule_id: r.cost_row_key?.startsWith('prepaid:') ? r.id : undefined,
      id: r.cost_row_key || r.id,
    }));
  }
  if (user) data.rows = await attachWalletBalances(user, data.rows);
  return data;
}
export async function report(book: string | string[], params: URLSearchParams, user?: string) {
  return reportResult(
    reportFilter(book, params, true, true),
    movementReportSource,
    user,
    params.get('basis') !== 'cashflow',
  );
}
export async function personalWalletReport(user: string, params: URLSearchParams) {
  return reportResult(await personalWalletFilter(user, params), personalMovementReportSource, user, false);
}
export async function personalExpenseReport(user: string, params: URLSearchParams, bookIds?: string[]) {
  const accessible = (
    await db.query('SELECT book_id FROM members WHERE user_id=$1 ORDER BY book_id', [user])
  ).rows.map(r => r.book_id as string);
  const selected = bookIds || accessible;
  if (selected.some(id => !accessible.includes(id))) throw new Failure('没有此账本的查看权限', 403);
  const filter = reportFilter(selected, params, true, true);
  filter.values.push(user);
  const owner = '$' + filter.values.length;
  filter.where += " AND t.kind<>'transfer'";
  const result = await reportResult(filter, personalMovementReportSource, user, true, owner);
  const contribution = await db.query(
    'SELECT COALESCE(sum(amount),0) AS total FROM family_contributions WHERE member_id=$1 AND date BETWEEN $2 AND $3',
    [user, filter.input.from, filter.input.to],
  );
  return { ...result, familyContribution: Number(contribution.rows[0].total) };
}
export async function familyOverview(user: string, params: URLSearchParams) {
  const { familyId, from, to } = z
    .object({ familyId: z.string().uuid(), from: date, to: date })
    .parse(Object.fromEntries(params));
  if (to < from) throw new Failure('结束日期不能早于开始日期');
  if (
    !(await db.query('SELECT 1 FROM family_members WHERE family_id=$1 AND user_id=$2', [familyId, user]))
      .rowCount
  )
    throw new Failure('无权访问此家庭', 403);
  const contributions = (
    await db.query(
      `
    SELECT u.id,u.name,COALESCE(sum(c.amount),0) AS amount
    FROM family_members m JOIN users u ON u.id=m.user_id
    LEFT JOIN family_contributions c ON c.family_id=m.family_id AND c.member_id=m.user_id AND c.date BETWEEN $2 AND $3
    WHERE m.family_id=$1 GROUP BY u.id ORDER BY u.name,u.id`,
      [familyId, from, to],
    )
  ).rows.map(r => ({ id: r.id as string, name: r.name as string, amount: Number(r.amount) }));
  const accounts = (
    await db.query('SELECT id,name,type,opening FROM accounts WHERE family_id=$1', [familyId])
  ).rows;
  const expenses = (
    await db.query(
      `
    WITH entries AS (
      SELECT DISTINCT ON (COALESCE(t.event_id,t.id)) t.* FROM transactions t
      WHERE t.account_id=ANY($1::uuid[]) AND t.kind IN ('expense','refund') AND NOT t.deleted AND t.date BETWEEN $2 AND $3
      ORDER BY COALESCE(t.event_id,t.id),t.created_at,t.id
    ), categorized AS (
      SELECT t.kind, (${claimRecipient} IS NOT NULL OR EXISTS (
        SELECT 1 FROM transactions original JOIN expense_claims ec ON ec.event_id=COALESCE(original.event_id,original.id)
        WHERE original.id=t.refund_of AND ec.status='accepted'
      )) AS claimed, p FROM entries t CROSS JOIN LATERAL jsonb_array_elements(${categoryPartsSql()}) p
    ) SELECT claimed,p->>'category' AS name,sum(${signedCategoryAmount}) AS amount FROM categorized GROUP BY 1,2 ORDER BY 1,3 DESC,2`,
      [accounts.map(a => a.id), from, to],
    )
  ).rows;
  const categories = expenses
    .filter(r => !r.claimed)
    .map(r => ({ name: r.name as string, amount: Number(r.amount) }));
  const due = (
    await db.query<{ debtor: string; creditor: string; remaining: number; pending: number }>(
      `WITH shares AS (
       SELECT t.id,a.owner_id AS creditor,(part->>'userId')::uuid AS debtor,(part->>'amount')::bigint AS share
       FROM family_expense_shares f JOIN transactions t ON t.id=f.transaction_id AND NOT t.deleted
       JOIN books b ON b.id=t.book_id AND b.family_id=f.family_id
       JOIN members access ON access.book_id=b.id AND access.user_id=$2
       JOIN accounts a ON a.id=t.account_id AND a.owner_id=f.created_by
       CROSS JOIN LATERAL jsonb_array_elements(f.shares) part
       WHERE f.family_id=$1 AND t.kind='expense' AND a.owner_id<>(part->>'userId')::uuid
       AND t.date BETWEEN $3 AND $4
    ), amounts AS (
       SELECT s.*,COALESCE(sum(v.amount),0) AS assigned,
         COALESCE(sum(v.amount) FILTER (WHERE v.status='pending'),0) AS pending
       FROM shares s LEFT JOIN family_movements v ON v.expense_id=s.id AND v.sender_id=s.debtor AND v.status<>'cancelled'
       GROUP BY s.id,s.creditor,s.debtor,s.share
    )
    SELECT debtor,creditor,sum(greatest(share-assigned,0))::float8 AS remaining,sum(pending)::float8 AS pending
    FROM amounts GROUP BY debtor,creditor HAVING sum(greatest(share-assigned,0)+pending)>0 ORDER BY remaining DESC,debtor,creditor`,
      [familyId, user, from, to],
    )
  ).rows;
  const { summary } = await walletFunds(accounts, from, to);
  return {
    due,
    contributions,
    categories,
    commonExpense: categories.reduce((n, c) => n + c.amount, 0),
    claimedExpense: expenses.filter(r => r.claimed).reduce((n, r) => n + Number(r.amount), 0),
    openingBalance: summary.openingBalance,
    closingBalance: summary.closingBalance,
    surplus: summary.balanceChange,
  };
}
export async function exportCSV(
  book: string | string[],
  params: URLSearchParams,
  locale: Language = 'zh-CN',
  personalUser?: string,
) {
  const rows: any[] = [];
  const pageParams = new URLSearchParams(params);
  pageParams.set('limit', '200');
  for (let offset = 0; ; offset += 200) {
    pageParams.set('offset', String(offset));
    const page = personalUser
      ? params.get('scope') === 'personal_expense'
        ? await personalExpenseReport(personalUser, pageParams, Array.isArray(book) ? book : undefined)
        : await personalWalletReport(personalUser, pageParams)
      : await report(book, pageParams);
    rows.push(...page.rows);
    if (offset + 200 >= page.totals.count) break;
  }
  const escape = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [
    [
      '日期',
      '类型',
      '金额（元）',
      '账户',
      '交易对方',
      '分类',
      '商品摘要',
      '订单号',
      '流水号',
      '备注',
      '记录人',
      '商品明细',
      '转入账户',
      '账目标题',
      '整单金额（元）',
      '分类计入金额',
    ]
      .map(v => escape(translate(v, locale)))
      .join(','),
  ];
  for (const r of rows)
    lines.push(
      [
        r.date,
        translate(
          (
            { income: '收入', expense: '支出', refund: '退款到账', transfer: '账户转账' } as Record<
              string,
              string
            >
          )[r.kind],
          locale,
        ),
        ((r.matched_amount ?? r.amount) / 100).toFixed(2),
        r.cost_row_key
          ? locale === 'en'
            ? 'Allocated cost'
            : '当期分摊'
          : accountLabel(
              {
                name: r.account_name,
                type: r.account_type,
                holder: r.account_holder,
                institution: r.account_institution,
                suffix: r.account_suffix,
                ownership: r.account_ownership,
              },
              locale,
            ),
        r.payee,
        r.category,
        r.product,
        r.order_id,
        r.external_id,
        r.note,
        r.creator_name,
        (r.line_items || [])
          .map(
            (i: any) =>
              `${i.name} × ${i.quantity ?? (locale === 'en' ? 'not specified' : '未填写')}：${i.amount === null ? translate('待补充', locale) : (i.amount / 100).toFixed(2) + (' ' + deployment().currency)}`,
          )
          .join('；'),
        r.target_account ? accountLabel(r.target_account, locale) : r.target_name,
        r.title || r.payee || r.product,
        (r.amount / 100).toFixed(2),
        (r.category_parts || []).map((p: any) => `${p.category}: ${(p.amount / 100).toFixed(2)}`).join('；'),
      ]
        .map(escape)
        .join(','),
    );
  return '\ufeff' + lines.join('\r\n');
}
