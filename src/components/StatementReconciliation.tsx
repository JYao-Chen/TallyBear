'use client';
import { useEntryDetail } from './EntryDetailContext';
import { api } from '@/lib/client-api';
import type { LedgerRow } from '@/lib/ledger-types';
import { useMask } from './ThemeProvider';
import { useState } from 'react';
import { Rows3 } from 'lucide-react';
import { formatMoney } from '@/lib/deployment';
import type { StatementReconciliation as Result, StatementRecord } from '@/lib/statement-reconciliation';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';
import { Button, Segmented } from '@/ui';
import { newId } from '@/lib/client-id';
import styles from './StatementReconciliation.module.css';

function RecordLine({ item }: { item: StatementRecord }) {
  const { t: tr } = useI18n();
  const mask = useMask();
  return (
    <div className="reconciliation-row">
      <span>
        <strong>{item.title || item.payee || tr('未识别交易对方')}</strong>
        <small>
          {item.date}
          {item.occurredAt ? ' · ' + item.occurredAt : ''}
          {item.orderId ? ' · ' + tr('订单号') + ' ' + mask(item.orderId) : ''}
          {item.externalId ? ' · ' + tr('流水号') + ' ' + mask(item.externalId) : ''}
        </small>
      </span>
      <strong>{formatMoney(item.amount)}</strong>
    </div>
  );
}
export function Comparison({ item }: { item: Result['ambiguous'][number] | Result['matched'][number] }) {
  const { t: tr } = useI18n();
  const mask = useMask();
  const { statement, ledger } = item;
  const open = useEntryDetail();
  const [error, fail] = useState('');
  async function showCandidate() {
    if (!ledger?.book_id || !open) return;
    fail('');
    try {
      const rows = await api<LedgerRow[]>(
        'books/' + ledger.book_id + '/transactions?id=' + encodeURIComponent(ledger.id),
      );
      if (!rows.length) throw new Error('记录不存在或已删除');
      open(rows[0]);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  const fields = [
    ['金额', (r: StatementRecord) => formatMoney(r.amount)],
    ['商家', (r: StatementRecord) => r.payee || r.title],
    [
      '类型',
      (r: StatementRecord) =>
        tr(
          ({ expense: '支出', income: '收入', transfer: '转账', refund: '退款' } as Record<string, string>)[
            r.kind
          ] || r.kind,
        ),
    ],
    ['日期', (r: StatementRecord) => r.date],
    ['时间', (r: StatementRecord) => r.occurredAt],
    ['平台', (r: StatementRecord) => r.platform],
    ['流水号', (r: StatementRecord) => mask(r.externalId)],
    ['订单号', (r: StatementRecord) => mask(r.orderId)],
  ] as const;
  return (
    <section className={styles.comparison}>
      <div className={styles.reason}>
        {'confidence' in item && (
          <strong>
            {tr({ certain: '确定匹配', likely: '可能匹配', sequence: '按顺序匹配' }[item.confidence])}
          </strong>
        )}
        <span>{tr(item.reason)}</span>
      </div>
      {ledger ? (
        <table>
          <thead>
            <tr>
              <th scope="col">{tr('字段')}</th>
              <th scope="col">{tr('导入账单')}</th>
              <th scope="col">{tr('账本记录')}</th>
            </tr>
          </thead>
          <tbody>
            {fields.map(([label, read]) => {
              const left = read(statement),
                right = read(ledger);
              return left || right ? (
                <tr key={label} className={left !== right ? styles.diff : undefined}>
                  <th scope="row">{tr(label)}</th>
                  <td>{left || '—'}</td>
                  <td>{right || '—'}</td>
                </tr>
              ) : null;
            })}
          </tbody>
        </table>
      ) : (
        <RecordLine item={statement} />
      )}
      {open && typeof ledger?.book_id === 'string' && (
        <Button size="sm" onClick={showCandidate}>
          {tr('查看候选交易')}
        </Button>
      )}
      {error && <p role="alert">{tr(error)}</p>}
    </section>
  );
}
export function StatementReconciliation({ result }: { result: Result }) {
  const { t: tr } = useI18n(),
    s = result.summary;
  const tabs = [
    ...(s.missing > 0 ? [{ value: 'missing', label: `${tr('疑似漏记')} (${s.missing})` }] : []),
    ...(s.ambiguous > 0 ? [{ value: 'ambiguous', label: `${tr('待判断')} (${s.ambiguous})` }] : []),
    { value: 'matched', label: `${tr('已匹配')} (${s.matched})` },
    ...(s.ledgerOnly > 0 ? [{ value: 'ledgerOnly', label: `${tr('仅账本存在')} (${s.ledgerOnly})` }] : []),
  ];
  const [tab, setTab] = useState(tabs[0]?.value || 'matched');
  const activeTab = tabs.some(x => x.value === tab) ? tab : tabs[0]?.value || 'matched';
  return (
    <section className="statement-reconciliation" aria-label={tr('智能核对结果')}>
      <header>
        <div>
          <Rows3 size={20} />
          <h3>{tr('智能核对结果')}</h3>
        </div>
        <small>{tr(result.orientation === 'reversed' ? '已自动识别为倒序账单' : '按截图顺序完成对齐')}</small>
      </header>
      {s.statement > 0 && (
        <Button
          variant="secondary"
          onClick={() => {
            const lines = [
              ...result.matched.map(m => m.statement),
              ...result.ambiguous.map(m => m.statement),
              ...result.missing,
            ].map(r => ({
              ...r,
              id: newId(),
              accountId: r.accountId || '',
              category: r.category || '',
              payee: r.payee || '',
              note: r.note || '',
              source: tr('账单截图'),
            }));
            window.dispatchEvent(
              new CustomEvent('tallybear:reconcile', {
                detail: { id: newId(), source: tr('账单截图'), lines },
              }),
            );
          }}
        >
          {tr('在对账中心继续处理')}
        </Button>
      )}
      <Segmented
        className={styles.tabs}
        tabs
        label={tr('智能核对结果')}
        value={activeTab}
        onChange={setTab}
        options={tabs}
      />
      {activeTab === 'missing' && s.missing > 0 && (
        <div className="reconciliation-group">
          <p className="muted">{tr('疑似漏记 · 可送到草稿核对')}</p>
          <PagedList items={result.missing}>{item => <RecordLine item={item} />}</PagedList>
        </div>
      )}
      {activeTab === 'ambiguous' && s.ambiguous > 0 && (
        <div className="reconciliation-group">
          <p className="muted">{tr('证据不足，不自动合并')}</p>
          <PagedList items={result.ambiguous}>{item => <Comparison item={item} />}</PagedList>
        </div>
      )}
      {activeTab === 'matched' && (
        <div className="reconciliation-group">
          <PagedList items={result.matched}>{item => <Comparison item={item} />}</PagedList>
        </div>
      )}
      {activeTab === 'ledgerOnly' && s.ledgerOnly > 0 && (
        <div className="reconciliation-group">
          <PagedList items={result.ledgerOnly}>{item => <RecordLine item={item} />}</PagedList>
        </div>
      )}
      <p className="muted">
        {tr('编号与精确时间优先；同名同价记录仅在前后锚点足够时按顺序匹配。所有漏记候选仍需确认后才会入账。')}
      </p>
    </section>
  );
}
