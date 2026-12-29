'use client';
import { useState, useEffect, useRef } from 'react';
import { FileSpreadsheet, ArrowLeft, ClipboardPaste, ScanLine, History, Search } from 'lucide-react';
import { Button, Card, EmptyState, Input, TextArea, Sheet, Chip, Money, ConfirmDialog, ListRow } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import { PagedList } from '@/components/PagedList';
import { QuickEntry } from '@/components/QuickEntry';
import type { Account } from '@/components/AccountsPanel';
import type { ManagedBook } from '@/components/ManagementPages';
import type { Draft } from '@/components/DraftReview';
import { Comparison } from '@/components/StatementReconciliation';
import { api } from '@/lib/client-api';
import { newId } from '@/lib/client-id';
import { readStatementFile, parseTable, type StatementInput } from '@/lib/bill-import';
import {
  lowRisk,
  readyToPost,
  type StatementBatch,
  type BatchItem,
  type BatchInfo,
  type Candidate,
} from '@/lib/statement-batch';
import s from './center.module.css';

const states = { review: '核对中', posted: '已完成', reversed: '已撤销' };
const decisions = { pending: '待处理', create: '新增', ignore: '忽略', link: '已关联' };
const issues = { missing: '疑似漏记', duplicate: '疑似重复', conflict: '冲突', invalid: '待补全' };
type Props = {
  book: string;
  books: ManagedBook[];
  accounts: Account[];
  categories: { name: string; icon: string; archived: boolean }[];
  canWrite: boolean;
  initial?: StatementInput;
  onStarted: () => void;
  onChanged: () => void;
  onAssistant: () => void;
};
function SearchLedger({
  path,
  item,
  close,
  link,
  busy,
  error,
}: {
  path: string;
  item: BatchItem;
  close: () => void;
  link: (ref: Candidate) => void;
  busy: boolean;
  error: string;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState(item.line.payee || item.line.date),
    [rows, setRows] = useState<Candidate[] | null>(null),
    [problem, fail] = useState('');
  const [chosen, choose] = useState<Candidate | undefined>(item.candidate);
  useEffect(() => {
    setRows(null);
    fail('');
    const controller = new AbortController();
    if (!q.trim()) return;
    const timer = setTimeout(
      () =>
        api<Candidate[]>(
          path + '?' + new URLSearchParams({ find: q.trim() }),
          'GET',
          undefined,
          controller.signal,
        )
          .then(items => {
            if (!controller.signal.aborted) setRows(items.filter(r => r.kind === item.line.kind));
          })
          .catch(e => {
            if (!controller.signal.aborted) fail(e.message);
          }),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, item.line.kind, path]);
  return (
    <Sheet
      open
      title={t('关联已有交易')}
      onClose={close}
      footer={
        <Button
          variant="primary"
          disabled={busy || !chosen || chosen.kind !== item.line.kind}
          onClick={() => chosen && link(chosen)}
        >
          {t('确认关联，不重复入账')}
        </Button>
      }
    >
      <Input
        placeholder={t('商家、日期、流水号或订单号')}
        aria-label={t('查找已有交易')}
        value={q}
        onChange={e => setQ(e.target.value)}
      />
      {(error || problem) && <p role="alert">{t(error || problem)}</p>}
      {chosen && <Comparison item={{ statement: item.line, ledger: chosen, reason: '请核对是否为同一笔' }} />}
      {rows?.length === 0 && <p>{t('没有匹配结果')}</p>}
      {rows && (
        <PagedList items={rows} pageSize={5} resetKey={q}>
          {r => (
            <ListRow
              title={r.payee || r.title || t('未命名')}
              meta={[r.date, r.occurredAt, r.platform, r.externalId || r.orderId].filter(Boolean).join(' · ')}
              end={<Money value={r.amount} />}
              selected={chosen?.id === r.id}
              onClick={() => choose(r)}
            />
          )}
        </PagedList>
      )}
    </Sheet>
  );
}
export default function ReconciliationCenter({
  book,
  books,
  accounts,
  categories,
  initial,
  canWrite,
  onChanged,
  onStarted,
  onAssistant,
}: Props) {
  const { t, locale } = useI18n();
  const path = 'books/' + book + '/reconciliation';
  const [batch, setBatch] = useState<StatementBatch | null>(null),
    [list, setList] = useState<{ items: BatchInfo[]; more: boolean } | null>(null);
  const [offset, page] = useState(0),
    [busy, working] = useState(false),
    [error, fail] = useState(''),
    [refresh, reload] = useState(0);
  const [filter, select] = useState('pending'),
    [paste, showPaste] = useState(false),
    [text, write] = useState('');
  const [edit, showEdit] = useState<BatchItem | null>(null),
    [link, showLink] = useState<BatchItem | null>(null);
  const [confirm, ask] = useState<'post' | 'reverse' | 'ignore' | ''>('');
  const [excluded, setExcluded] = useState(new Set<string>());
  const [messages, showMessages] = useState<string[]>([]);
  const received = useRef('');
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (batch || initial) return;
    const controller = new AbortController();
    setList(null);
    api<{ items: BatchInfo[]; more: boolean }>(
      path + '?offset=' + offset,
      'GET',
      undefined,
      controller.signal,
    )
      .then(d => {
        if (!controller.signal.aborted) setList(d);
      })
      .catch(e => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [path, offset, batch, initial, refresh]);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    fail('');
    working(true);
    try {
      await task();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  function show(data: StatementBatch) {
    setBatch(data);
    select(data.summary.pending ? 'pending' : 'all');
    setExcluded(new Set());
  }
  async function start(input: StatementInput) {
    const data = await api<StatementBatch>(path, 'POST', {
      operation: 'start',
      id: input.id,
      source: input.source,
      lines: input.lines,
    });
    show(data);
    showPaste(false);
    write('');
    showMessages([
      ...(input.skipped ? [t('已跳过未支付或非收支记录 {0} 笔', [input.skipped])] : []),
      ...(input.warnings || []),
    ]);
    onStarted();
  }
  useEffect(() => {
    if (initial && received.current !== initial.id) {
      received.current = initial.id;
      void run(() => start(initial));
    }
  }, [initial?.id]);
  const open = (id: string) =>
    run(async () => {
      show(await api<StatementBatch>(path + '?id=' + id));
    });
  const chooseFilter = (mode: string) => {
    select(mode);
    setExcluded(new Set());
  };
  function mutate(data: object) {
    if (!batch) return;
    return run(async () => {
      const updated = await api<StatementBatch>(path, 'POST', {
        id: batch.id,
        version: batch.version,
        ...data,
      });
      setBatch(updated);
      ask('');
      showEdit(null);
      showLink(null);
      setExcluded(new Set());
      if (!updated.summary.pending || updated.state !== 'review') select('all');
      if (batch.state !== updated.state) onChanged();
    });
  }
  const decide = (row: BatchItem, change: object) =>
    mutate({ operation: 'decide', line: row.line.id, change });
  const items = batch?.items || [];
  const visible = items.filter(r => filter === 'all' || filter === r.decision || filter === r.issue);
  const pending = visible.filter(r => r.decision === 'pending' && !excluded.has(r.line.id));
  const safe = pending.filter(lowRisk),
    certain = pending.filter(r => r.certain && r.candidate?.version);
  const bulk = (choice: string, rows: BatchItem[]) =>
    mutate({ operation: 'batch', choice, ids: rows.map(r => r.line.id) });
  const editable = canWrite && batch?.state === 'review';
  const warning = error && (
    <p className={s.error} role="alert">
      {t(error)}
    </p>
  );
  if (!batch)
    return (
      <div className={s.page}>
        {canWrite && (
          <Card title={t('核对账单')}>
            <div className={s.actions}>
              <Button variant="primary" disabled={busy} onClick={() => file.current?.click()}>
                <FileSpreadsheet size={18} />
                {t('导入 CSV')}
              </Button>
              <input
                hidden
                type="file"
                ref={file}
                accept=".csv"
                onChange={e => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen) void run(async () => start(await readStatementFile(chosen, accounts, newId)));
                }}
              />
              <Button disabled={busy} onClick={() => showPaste(true)}>
                <ClipboardPaste size={18} />
                {t('粘贴表格')}
              </Button>
              <Button disabled={busy} onClick={onAssistant}>
                <ScanLine size={18} />
                {t('核对账单截图')}
              </Button>
            </div>
          </Card>
        )}
        {warning}
        {error && (
          <div className={s.actions}>
            <Button
              onClick={() => {
                fail('');
                if (initial) void run(() => start(initial));
                else reload(n => n + 1);
              }}
            >
              {t('重试')}
            </Button>
            {initial && (
              <Button
                onClick={() => {
                  fail('');
                  onStarted();
                }}
              >
                {t('取消')}
              </Button>
            )}
          </div>
        )}
        {paste && (
          <Sheet
            open
            title={t('粘贴表格')}
            onClose={() => showPaste(false)}
            footer={
              <Button
                variant="primary"
                disabled={!text.trim() || busy}
                onClick={() =>
                  run(() =>
                    start({ id: newId(), source: t('粘贴表格'), lines: parseTable(text, accounts, newId) }),
                  )
                }
              >
                {t('预览并核对')}
              </Button>
            }
          >
            <p>
              {t(
                '每行一笔，用制表符或逗号分列。依次填写日期、支出或收入或退款、金额、商家、分类、钱包、流水号。',
              )}
            </p>
            <TextArea
              rows={7}
              value={text}
              aria-label={t('账单内容')}
              onChange={e => write(e.target.value)}
              placeholder={t('2026-12-20,支出,23.50,咖啡店,餐饮,微信钱包')}
            />
            {warning}
          </Sheet>
        )}
        <Card title={t('对账历史')}>
          {list?.items.length === 0 ? (
            <EmptyState title={t('还没有对账批次')} pose="thinking" />
          ) : list ? (
            <>
              {list.items.map(r => (
                <ListRow
                  key={r.id}
                  disabled={busy}
                  title={r.source}
                  meta={
                    new Date(r.updated_at).toLocaleString(locale) +
                    ' · ' +
                    t('共 {0} 笔，待处理 {1} 笔', [r.summary.total, r.summary.pending])
                  }
                  end={<Chip>{t(states[r.state])}</Chip>}
                  onClick={() => open(r.id)}
                />
              ))}
              <div className={s.actions}>
                {offset > 0 && <Button onClick={() => page(offset - 20)}>{t('上一页')}</Button>}
                {list.more && <Button onClick={() => page(offset + 20)}>{t('下一页')}</Button>}
              </div>
            </>
          ) : (
            !error && <p role="status">{t('读取中…')}</p>
          )}
        </Card>
      </div>
    );
  const summary = batch.summary;
  const preview = confirm === 'ignore' ? pending : items.filter(i => i.decision === 'create');
  return (
    <div className={s.page}>
      <Card
        title={batch.source}
        action={
          <Button
            disabled={busy}
            onClick={() => {
              setBatch(null);
              showMessages([]);
              fail('');
            }}
          >
            <ArrowLeft size={16} />
            {t('对账历史')}
          </Button>
        }
      >
        <div className={s.actions}>
          <Chip>{t(states[batch.state])}</Chip>
          {summary.from && (
            <span>
              {summary.from} – {summary.to}
            </span>
          )}
          <span>{t('共 {0} 笔，待处理 {1} 笔', [summary.total, summary.pending])}</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(batch.id)}>
            <History size={15} />
            {t('重新读取')}
          </Button>
        </div>
        {messages.length > 0 && (
          <details>
            <summary>{t('导入提示')}</summary>
            {messages.map((m, i) => (
              <p key={i}>{m}</p>
            ))}
          </details>
        )}
        <div className={s.modes}>
          {[
            ['all', '全部', summary.total],
            ...Object.entries(issues).map(([k, v]) => [k, v, summary[k as keyof typeof issues]]),
            ...Object.entries(decisions).map(([k, v]) => [k, v, summary[k as keyof typeof decisions]]),
          ].map(([k, v, n]) => (
            <Button key={k} size="sm" aria-pressed={filter === k} onClick={() => chooseFilter(String(k))}>
              {t(v)} {n}
            </Button>
          ))}
        </div>
        {editable && (
          <div className={s.actions}>
            {safe.length > 0 && (
              <Button disabled={busy} onClick={() => bulk('new', safe)}>
                {t('标为补录 {0} 笔', [safe.length])}
              </Button>
            )}
            {certain.length > 0 && (
              <Button disabled={busy} onClick={() => bulk('certain', certain)}>
                {t('关联确定匹配 {0} 笔', [certain.length])}
              </Button>
            )}
            {pending.length > 0 && (
              <Button disabled={busy} onClick={() => ask('ignore')}>
                {t('忽略选中 {0} 笔', [pending.length])}
              </Button>
            )}
            <Button disabled={busy || !!summary.pending} variant="primary" onClick={() => ask('post')}>
              {t('确认处理结果')}
            </Button>
          </div>
        )}
        {canWrite && batch.state === 'posted' && summary.create > 0 && (
          <Button variant="danger" onClick={() => ask('reverse')}>
            {t('撤销本批新增')}
          </Button>
        )}
        {warning}
      </Card>
      {!visible.length && (
        <EmptyState
          title={t('当前状态没有记录')}
          action={<Button onClick={() => chooseFilter('all')}>{t('全部')}</Button>}
        />
      )}
      <PagedList items={visible} resetKey={filter} pageSize={8}>
        {item => (
          <Card>
            <div className={s.actions}>
              {editable && item.decision === 'pending' && (
                <label>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={!excluded.has(item.line.id)}
                    onChange={e => {
                      const next = new Set(excluded);
                      if (e.target.checked) next.delete(item.line.id);
                      else next.add(item.line.id);
                      setExcluded(next);
                    }}
                  />
                  {t('选中')}
                </label>
              )}
              <Chip tone={item.issue === 'conflict' || item.issue === 'invalid' ? 'attention' : 'neutral'}>
                {t(issues[item.issue])}
              </Chip>
              <strong>{t(decisions[item.decision])}</strong>
              <span>{item.line.source}</span>
            </div>
            <Comparison
              item={{ statement: item.line, ledger: item.linked || item.candidate, reason: item.reason }}
            />
            {item.original && (
              <details>
                <summary>{t('查看原始导入值')}</summary>
                <Comparison item={{ statement: item.original, ledger: item.line, reason: '核对前后' }} />
              </details>
            )}
            {editable && (
              <div className={s.actions}>
                <Button disabled={busy} onClick={() => showEdit(item)}>
                  {t('核对后补录')}
                </Button>
                <Button disabled={busy} onClick={() => showLink(item)}>
                  <Search size={15} />
                  {t('关联已有交易')}
                </Button>
                {item.decision !== 'ignore' && (
                  <Button disabled={busy} onClick={() => decide(item, { action: 'ignore' })}>
                    {t('忽略')}
                  </Button>
                )}
                {item.decision !== 'pending' && (
                  <Button disabled={busy} variant="ghost" onClick={() => decide(item, { action: 'pending' })}>
                    {t('重新判断')}
                  </Button>
                )}
              </div>
            )}
          </Card>
        )}
      </PagedList>
      {edit && (
        <Sheet open wide title={t('核对后补录')} onClose={() => showEdit(null)}>
          {warning}
          <QuickEntry
            book={book}
            books={books.filter(b => b.id === book)}
            accounts={accounts}
            categories={categories}
            reviewDraft={{ ...edit.line, action: 'create' }}
            onSave={async (line: Draft) => {
              if (readyToPost(line)) await decide(edit, { action: 'create', line });
            }}
            onCancel={() => showEdit(null)}
          />
        </Sheet>
      )}
      {link && (
        <SearchLedger
          path={path}
          item={link}
          close={() => showLink(null)}
          link={target => decide(link, { action: 'link', target })}
          busy={busy}
          error={error}
        />
      )}
      {confirm && (
        <ConfirmDialog
          open
          busy={busy}
          danger={confirm === 'reverse'}
          title={t(
            confirm === 'post' ? '确认本批入账' : confirm === 'ignore' ? '确认忽略' : '确认撤销本批新增',
          )}
          onCancel={() => {
            ask('');
            fail('');
          }}
          onConfirm={() => (confirm === 'ignore' ? bulk('ignore', pending) : mutate({ operation: confirm }))}
        >
          {warning}
          {confirm !== 'ignore' && (
            <>
              <p>
                {t('新增 {0} 笔，关联 {1} 笔，忽略 {2} 笔', [summary.create, summary.link, summary.ignore])}
              </p>
              <p>
                {t('支出')} <Money value={summary.expense} /> · {t('收入')} <Money value={summary.income} /> ·{' '}
                {t('退款')} <Money value={summary.refund} /> · {t('转账')} <Money value={summary.transfer} />
              </p>
            </>
          )}
          {confirm === 'reverse' && <p>{t('仅将以下新增交易移入回收站，已关联的原交易不变。')}</p>}
          <PagedList items={preview}>
            {r => (
              <ListRow
                title={r.line.title || r.line.payee || r.line.category}
                meta={r.line.date}
                end={<Money value={r.line.amount} />}
              />
            )}
          </PagedList>
        </ConfirmDialog>
      )}
    </div>
  );
}
