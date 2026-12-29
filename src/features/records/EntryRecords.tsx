'use client';
import { useEffect, useState } from 'react';
import { BookMarked, Star, Search, FileText, ChevronRight } from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Select,
  Chip,
  EmptyState,
  Sheet,
  Money,
  CheckboxRow,
  ConfirmDialog,
  Segmented,
} from '@/ui';
import { DateField } from '@/components/DateField';
import { useI18n } from '@/components/LanguageProvider';
import { PagedList } from '@/components/PagedList';
import { uploadReceipt } from '@/lib/upload-receipt';
import { api } from '@/lib/client-api';
import { recordingDate } from '@/lib/entry-time';
import {
  convertForeign,
  reimbursementLabels,
  type EntryRecord,
  type ListedRecord,
  type RecordFilter,
  type Related,
} from '@/lib/entry-records';
import { ForeignFields } from './ForeignFields';
import s from './records.module.css';

type Key = { book: string; id: string };
type Link = { onOpen: (id: string) => void };
export function EntryTools({ book, id, onOpen, canWrite }: { canWrite: boolean } & Key & Link) {
  const { t } = useI18n();
  const [view, set] = useState<'record' | 'similar' | null>(null);
  return (
    <>
      <div className={s.row}>
        <Button size="sm" onClick={() => set('record')}>
          <BookMarked size={17} />
          {t('收藏与单据')}
        </Button>
        <Button size="sm" onClick={() => set('similar')}>
          <Search size={17} />
          {t('相似交易')}
        </Button>
        <a
          className={s.external}
          target="_blank"
          rel="noreferrer"
          href={'/entries?' + new URLSearchParams({ book, transaction: id })}
        >
          {t('新窗口查看')}
        </a>
      </div>
      {view === 'record' && <EditRecord book={book} id={id} canWrite={canWrite} onClose={() => set(null)} />}
      {view === 'similar' && <Similar book={book} id={id} onOpen={onOpen} close={() => set(null)} />}
    </>
  );
}

function Similar({ book, id, onOpen, close }: Key & Link & { close: () => void }) {
  const { t } = useI18n();
  const [by, group] = useState<'payee' | 'product'>('payee');
  const [items, set] = useState<Related[] | null>(null),
    [error, fail] = useState(''),
    [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    set(null);
    fail('');
    api<Related[]>(
      'books/' + book + '/similar?' + new URLSearchParams({ id, kind: by }),
      'GET',
      undefined,
      controller.signal,
    )
      .then(rows => {
        if (!controller.signal.aborted) set(rows);
      })
      .catch(e => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [book, id, by, revision]);
  return (
    <Sheet open title={t('相似交易')} onClose={close}>
      <Segmented
        label={t('匹配条件')}
        value={by}
        onChange={group}
        options={[
          { value: 'payee', label: t('同商家') },
          { value: 'product', label: t('同商品') },
        ]}
      />
      {error ? (
        <Button onClick={() => reload(n => n + 1)}>
          {t(error)} · {t('重试')}
        </Button>
      ) : !items ? (
        <p>{t('读取中…')}</p>
      ) : !items.length ? (
        <EmptyState title={t('没有匹配结果')} />
      ) : (
        <PagedList items={items}>
          {item => (
            <button
              className={s.result}
              type="button"
              onClick={() => {
                close();
                onOpen(item.id);
              }}
            >
              <span>
                {item.title || item.payee || item.category}
                <small>
                  {item.date} · {item.category}
                </small>
              </span>
              <Money value={item.amount} />
              <ChevronRight size={16} />
            </button>
          )}
        </PagedList>
      )}
    </Sheet>
  );
}

function EditRecord({ book, id, canWrite, onClose }: Key & { canWrite: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [data, set] = useState<ListedRecord | null>(null),
    [error, fail] = useState(''),
    [busy, working] = useState(false),
    [retry, reload] = useState(0);
  const [removing, remove] = useState(false);
  const path = 'books/' + book + '/records';
  useEffect(() => {
    const controller = new AbortController();
    fail('');
    api<ListedRecord>(path + '?id=' + id, 'GET', undefined, controller.signal)
      .then(v => {
        if (!controller.signal.aborted) set(v);
      })
      .catch(e => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [path, id, retry]);
  async function upload(f: File) {
    fail('');
    working(true);
    try {
      const picture = await uploadReceipt(book, f, 'invoice');
      set(old => old && { ...old, file: picture.data.split('/').at(-1)! });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  async function save(v: ListedRecord) {
    if (v.foreign && convertForeign(v.foreign) !== v.amount) {
      fail('请核对原币金额、汇率与本位币金额');
      return;
    }
    fail('');
    working(true);
    try {
      await api<EntryRecord>(path, 'PUT', v);
      window.dispatchEvent(new Event('tallybear:records'));
      onClose();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  return (
    <Sheet
      open
      title={t('我的单据')}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        canWrite &&
        data && (
          <Button variant="primary" disabled={busy} onClick={() => save(data)}>
            {t('保存单据')}
          </Button>
        )
      }
    >
      {error && <p role="alert">{t(error)}</p>}
      {!data ? (
        error ? (
          <Button onClick={() => reload(n => n + 1)}>{t('重试')}</Button>
        ) : (
          <p>{t('读取中…')}</p>
        )
      ) : (
        <>
          <strong>
            {data.title || data.payee || data.category} · <Money value={data.amount} />
          </strong>
          <fieldset disabled={busy || !canWrite} className={s.edit}>
            <CheckboxRow
              title={t('收藏这笔交易')}
              checked={data.favorite}
              onChange={e => set({ ...data, favorite: e.target.checked })}
              icon={<Star size={17} />}
            />
            <label>
              {t('耐用品名称或型号')}
              <Input
                value={data.asset}
                maxLength={120}
                onChange={e => set({ ...data, asset: e.target.value })}
              />
            </label>
            <label>
              {t('保修截止日')}
              <DateField type="date" value={data.warranty} onChange={v => set({ ...data, warranty: v })} />
            </label>
            {data.kind === 'expense' && (
              <label>
                {t('报销进度')}
                <Select
                  value={data.reimbursement}
                  onChange={e =>
                    set({ ...data, reimbursement: e.target.value as EntryRecord['reimbursement'] })
                  }
                >
                  {Object.entries(reimbursementLabels).map(([v, label]) => (
                    <option value={v} key={v}>
                      {t(label)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <label>
              {t('发票号码')}
              <Input
                value={data.invoice}
                maxLength={120}
                onChange={e => set({ ...data, invoice: e.target.value })}
              />
            </label>
            {!data.file ? (
              <label>
                {t('上传发票图片')}
                <Input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                  }}
                />
              </label>
            ) : (
              <div className={s.row}>
                <a target="_blank" rel="noreferrer" href={'/api/receipts/' + data.file}>
                  <FileText size={16} />
                  {t('查看发票')}
                </a>
                <Button variant="ghost" onClick={() => remove(true)}>
                  {t('移除发票图片')}
                </Button>
              </div>
            )}
            <ForeignFields value={data.foreign} change={foreign => set({ ...data, foreign })} />
          </fieldset>
          <ConfirmDialog
            open={removing}
            title={t('移除发票图片')}
            onCancel={() => remove(false)}
            onConfirm={() => {
              set({ ...data, file: null });
              remove(false);
            }}
          >
            {t('保存后将解除发票图片关联。')}
          </ConfirmDialog>
        </>
      )}
    </Sheet>
  );
}

export function EntryArchive({ book, onOpen }: { book: string } & Link) {
  const { t } = useI18n();
  const [filter, select] = useState<RecordFilter>('all'),
    [q, search] = useState(''),
    [items, set] = useState<ListedRecord[] | null>(null),
    [error, fail] = useState(''),
    [revision, reload] = useState(0);
  useEffect(() => {
    const update = () => reload(n => n + 1);
    window.addEventListener('tallybear:records', update);
    return () => window.removeEventListener('tallybear:records', update);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        set(null);
        fail('');
        api<ListedRecord[]>(
          'books/' + book + '/records?' + new URLSearchParams({ q, filter }),
          'GET',
          undefined,
          controller.signal,
        )
          .then(rows => {
            if (!controller.signal.aborted) set(rows);
          })
          .catch(e => {
            if (!controller.signal.aborted) fail(e.message);
          });
      },
      q ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [book, filter, q, revision]);
  const outstanding =
    items
      ?.filter(r => ['pending', 'submitted'].includes(r.reimbursement))
      .reduce((n, r) => n + r.amount, 0) ?? 0;
  return (
    <Card title={t('我的单据')}>
      <div className={s.row}>
        <Input
          placeholder={t('搜索商品、发票或商家')}
          aria-label={t('搜索商品、发票或商家')}
          value={q}
          maxLength={160}
          onChange={e => search(e.target.value)}
        />
        <Select
          aria-label={t('单据类型')}
          value={filter}
          onChange={e => select(e.target.value as RecordFilter)}
        >
          {Object.entries({
            all: '全部',
            favorite: '收藏',
            invoice: '发票',
            warranty: '耐用品与保修',
            reimburse: '报销',
            foreign: '外币',
          }).map(([k, v]) => (
            <option value={k} key={k}>
              {t(v)}
            </option>
          ))}
        </Select>
      </div>
      {outstanding > 0 && (
        <p>
          {t('未到账报销')} <Money value={outstanding} />
        </p>
      )}
      {error ? (
        <Button onClick={() => reload(n => n + 1)}>
          {t(error)} · {t('重试')}
        </Button>
      ) : !items ? (
        <p role="status">{t('读取中…')}</p>
      ) : !items.length ? (
        <EmptyState title={t('暂无单据')}>{t('在交易详情里添加收藏、保修、报销或发票。')}</EmptyState>
      ) : (
        <PagedList items={items} resetKey={q + filter}>
          {r => (
            <button type="button" className={s.result} onClick={() => onOpen(r.id)}>
              <span>
                <strong>
                  {r.favorite && <Star size={15} />} {r.asset || r.title || r.payee || r.category}
                </strong>
                <small>
                  {r.date} · {r.payee || r.category}
                </small>
                <span className={s.row}>
                  {r.warranty && (
                    <Chip tone={r.warranty < recordingDate() ? 'attention' : 'neutral'}>
                      {t('保修至 {0}', [r.warranty])}
                    </Chip>
                  )}
                  {r.reimbursement !== 'none' && <Chip>{t(reimbursementLabels[r.reimbursement])}</Chip>}
                  {(r.invoice || r.file) && <Chip>{t('发票')}</Chip>}
                  {r.foreign && (
                    <Chip>
                      {r.foreign.currency} {r.foreign.amount} × {r.foreign.rate}
                    </Chip>
                  )}
                </span>
              </span>
              <Money value={r.amount} />
              <ChevronRight size={16} />
            </button>
          )}
        </PagedList>
      )}
    </Card>
  );
}
