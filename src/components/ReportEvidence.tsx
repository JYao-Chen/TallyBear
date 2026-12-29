'use client';
import { useState, useEffect } from 'react';
import { Button, EmptyState, Money, Sheet } from '@/ui';
import { type LedgerReport, type LedgerRow } from '@/lib/ledger-types';
import { LIST_PAGE_SIZE } from '@/lib/pagination';
import { TransactionList } from './TransactionList';
import { useI18n } from './LanguageProvider';
import s from './RecordsPanel.module.css';

export function ReportEvidence({
  title,
  book,
  query,
  onSelect,
  onClose,
}: {
  title: string;
  book: string;
  query: string;
  onSelect: (row: LedgerRow) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<LedgerReport | null>(null),
    [error, setError] = useState(''),
    [retry, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const p = new URLSearchParams(query);
    p.set('offset', String(offset));
    p.set('limit', String(LIST_PAGE_SIZE));
    setData(null);
    setError('');
    fetch('/api/books/' + book + '/report?' + p, { signal: controller.signal })
      .then(async r => {
        const value = await r.json();
        if (!r.ok) throw Error(value.error);
        if (!controller.signal.aborted) setData(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('读取失败，点击重试');
      });
    return () => controller.abort();
  }, [query, book, offset, retry]);
  return (
    <Sheet open title={title} onClose={onClose}>
      {error ? (
        <Button onClick={() => reload(v => v + 1)}>{t(error)}</Button>
      ) : !data ? (
        <p role="status">{t('读取中…')}</p>
      ) : !data.rows.length ? (
        <EmptyState title={t('没有匹配结果')} />
      ) : (
        <>
          <p>
            {t('净支出')} <Money value={data.totals.expense - data.totals.refund} /> · {t('收入')}{' '}
            <Money value={data.totals.income} />
          </p>
          <TransactionList
            rows={data.rows}
            daily={data.daily}
            grouped={new URLSearchParams(query).get('sort')?.startsWith('date') ?? true}
            showBook
            onSelect={onSelect}
          />
          {data.totals.count > LIST_PAGE_SIZE && (
            <div className={s.actions}>
              <Button disabled={!offset} onClick={() => setOffset(v => v - LIST_PAGE_SIZE)}>
                {t('上一页')}
              </Button>
              <span>
                {offset + 1}–{offset + data.rows.length} / {data.totals.count}
              </span>
              <Button
                disabled={offset + data.rows.length >= data.totals.count}
                onClick={() => setOffset(v => v + LIST_PAGE_SIZE)}
              >
                {t('下一页')}
              </Button>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}
