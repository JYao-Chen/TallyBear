'use client';
import { useState } from 'react';
import { Button, Money, Sheet } from '@/ui';
import { useI18n } from './LanguageProvider';
import { PagedList } from './PagedList';
import s from './LedgerEntryDetail.module.css';

type Snapshot = {
  amount: number;
  kind: 'expense' | 'income' | 'transfer' | 'refund';
  category: string;
  date: string;
  deleted: boolean;
};
type Change = { previous: Snapshot; current_value: Snapshot; changed_at: string };
export function TransactionHistory({ book, id }: { book: string; id: string }) {
  const { t, locale } = useI18n();
  const [changes, setChanges] = useState<Change[] | null>(null),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(false);
  async function load() {
    setBusy(true);
    fail(false);
    try {
      const r = await fetch('/api/books/' + book + '/history?' + new URLSearchParams({ id }));
      if (!r.ok) throw Error();
      setChanges(await r.json());
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  const labels = { amount: '金额', kind: '类型', category: '分类', date: '交易日期', deleted: '记录状态' };
  function render(key: keyof Snapshot, row: Snapshot) {
    if (key === 'amount') return <Money value={row.amount} />;
    if (key === 'kind')
      return t({ expense: '支出', income: '收入', transfer: '转账', refund: '退款' }[row.kind]);
    if (key === 'deleted') return t(row.deleted ? '已删除' : '正常');
    return row[key];
  }
  return (
    <>
      <Button size="sm" disabled={busy} onClick={load}>
        {t(error ? '读取失败，点击重试' : '修改历史')}
      </Button>
      {changes && (
        <Sheet open title={t('修改历史')} onClose={() => setChanges(null)}>
          {!changes.length ? (
            <p>{t('启用历史记录后暂无金额、日期、类型、分类或删除状态变更。')}</p>
          ) : (
            <PagedList items={changes}>
              {c => (
                <article className={s.change}>
                  <time>{new Date(c.changed_at).toLocaleString(locale)}</time>
                  {(Object.keys(labels) as (keyof Snapshot)[])
                    .filter(k => c.previous[k] !== c.current_value[k])
                    .map(k => (
                      <div key={k}>
                        <strong>{t(labels[k])}</strong>
                        <span>
                          {render(k, c.previous)} → {render(k, c.current_value)}
                        </span>
                      </div>
                    ))}
                </article>
              )}
            </PagedList>
          )}
        </Sheet>
      )}
    </>
  );
}
