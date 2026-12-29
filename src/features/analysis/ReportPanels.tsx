'use client';
import { useState } from 'react';
import { Button, Card, Money, Select } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import { useEntryDetail } from '@/components/EntryDetailContext';
import { FinanceChart } from '@/components/InteractiveFinanceChart';
import { PagedList } from '@/components/PagedList';
import { PeriodDigest } from '@/components/PeriodDigest';
import { financeQueryParams } from '@/lib/finance-query';
import { productPack } from '@/lib/product-catalog';
import { priorRange } from '@/lib/period-insights';
import type { LedgerReport, LedgerRow } from '@/lib/ledger-types';
import { useResource } from '@/hooks/useResource';
import { pointsFor, queryPath, useExplorer, type ItemRow, type Point } from './explorer';
import s from '@/components/AnalysisExplorer.module.css';

export function TotalsView() {
  const { t } = useI18n();
  const {
    resource: { data },
  } = useExplorer();
  if (!data) return null;
  const { count, income, expense, refund } = data.totals;
  return (
    <section className={s.row} aria-label={t('金额汇总')}>
      <strong>{t('{0} 笔', [count])}</strong>
      {income !== 0 && (
        <span>
          {t('收入')} <Money value={income} />
        </span>
      )}
      {(income === 0 || expense !== 0 || refund !== 0) && (
        <span>
          {t('净支出')} <Money value={expense - refund} />
        </span>
      )}
      {refund !== 0 && (
        <span>
          {t('退款')} <Money value={refund} />
        </span>
      )}
    </section>
  );
}
export function SeriesView({ group }: { group: 'trend' | 'distribution' }) {
  const { t } = useI18n();
  const {
    chart,
    query,
    income,
    resource: { data },
  } = useExplorer();
  if (!query || !data) return null;
  const days = (Date.parse(query.to) - Date.parse(query.from)) / 86400000;
  const dimension =
    group === 'trend'
      ? (days > 92 ? 'monthly_' : days > 31 ? 'weekly_' : 'daily_') + (income ? 'income' : 'expense')
      : 'category';
  if (dimension === chart.dimension) return null;
  const rows = pointsFor(data, dimension, query, income);
  if (!rows.length) return null;
  return (
    <FinanceChart
      chart={{
        ...chart,
        filters: query,
        id: chart.id + '-' + group,
        dimension,
        panels: [],
        title: t(group === 'trend' ? '变化趋势' : '分类分布'),
        type: group === 'trend' ? 'line' : rows.length <= 7 && !rows.some(r => r.value < 0) ? 'pie' : 'bar',
        data: rows,
      }}
    />
  );
}

export function CompareView() {
  const { t } = useI18n();
  const {
    income,
    query,
    resource: { data },
  } = useExplorer();
  const last = query ? priorRange(query) : null;
  const prior = useResource<LedgerReport>(
    query && last ? queryPath({ ...query, ...last, offset: 0, limit: 1 }) : null,
  );
  if (prior.error) return <Button onClick={prior.retry}>{t('读取失败，点击重试')}</Button>;
  if (!data || !prior.data || !last) return null;
  const value = (d: LedgerReport) => (income ? d.totals.income : d.totals.expense - d.totals.refund);
  return (
    <Card title={t('上期对比')}>
      <div className={s.row}>
        <span>
          {last.from} – {last.to}
        </span>
        {prior.data.totals.count ? <Money value={value(prior.data)} /> : t('上期暂无记录')}
      </div>
      {!!prior.data.totals.count && (
        <div className={s.row}>
          <strong>{t('本期变化')}</strong>
          <Money tone="signed" value={value(data) - value(prior.data)} />
        </div>
      )}
    </Card>
  );
}

function EntryRows({
  rows,
  total,
  offset,
  onPage,
}: {
  rows: LedgerRow[];
  total: number;
  offset: number;
  onPage: (n: number) => void;
}) {
  const { t } = useI18n();
  const open = useEntryDetail();
  return (
    <section className={s.entries} aria-label={t('交易依据')}>
      {rows.map(raw => {
        const row = raw as ItemRow;
        return (
          <Button
            key={row.item_key || row.id}
            className={s.entry}
            variant="ghost"
            disabled={!open}
            onClick={() => open?.(row)}
          >
            <span>
              {row.item_name || row.title || row.payee || row.category}
              <small>
                {row.date} · {row.payee || row.account_name}
              </small>
            </span>
            {row.item_key ? (
              row.item_amount == null ? (
                '—'
              ) : (
                <Money value={row.item_amount} />
              )
            ) : (
              <Money value={row.matched_amount ?? row.amount} />
            )}
          </Button>
        );
      })}
      {!total && <p>{t('没有匹配结果')}</p>}
      {total > 10 && (
        <div className={s.row}>
          <Button size="sm" disabled={!offset} onClick={() => onPage(offset - 10)}>
            {t('上一页')}
          </Button>
          <span>
            {offset + 1}–{offset + rows.length} / {total}
          </span>
          <Button size="sm" disabled={offset + rows.length >= total} onClick={() => onPage(offset + 10)}>
            {t('下一页')}
          </Button>
        </div>
      )}
    </section>
  );
}
export function EvidenceView() {
  const {
    query,
    page,
    resource: { data },
  } = useExplorer();
  return data && query ? (
    <EntryRows offset={query.offset} onPage={page} rows={data.rows} total={data.totals.count} />
  ) : null;
}
export function DigestView() {
  const { t } = useI18n();
  const { original, base, resource, query } = useExplorer();
  const open = useEntryDetail();
  const scope = query
    ? { ...query, kind: original.reportKind ?? base?.kind ?? query.kind, offset: 0, limit: 1 }
    : null;
  const separate = scope && scope.kind !== query?.kind;
  const full = useResource<LedgerReport>(separate ? queryPath(scope) : null);
  const data = separate ? full.data : resource.data;
  if (full.error) return <Button onClick={full.retry}>{t('读取失败，点击重试')}</Button>;
  if (!scope || !open || !data) return null;
  return (
    <PeriodDigest
      key={JSON.stringify(scope)}
      book={scope.bookIds![0]}
      report={data}
      query={financeQueryParams(scope).toString()}
      onSelect={open}
    />
  );
}

type Prices = { data: Point[]; rows: ItemRow[]; totals: { count: number; unknownPrices: number } };
export function ProductsView() {
  const { t } = useI18n();
  const { query, chart, view, update } = useExplorer();
  const [offset, page] = useState(0);
  const source = query ? { ...query, basis: 'cashflow' as const, kind: 'expense' as const, offset: 0 } : null;
  const products = useResource<Prices>(
    source ? queryPath({ ...source, limit: 1 }, 'unit_price', 'product') : null,
  );
  const selection = products.data?.data;
  const name = selection?.find(p => p.name === view.product)?.name ?? selection?.[0]?.name;
  const exact =
    source && name ? '&' + new URLSearchParams({ groupField: 'product', groupValue: name }) : null;
  const daily = useResource<Prices>(
    source && exact ? queryPath({ ...source, offset }, 'unit_price', 'daily_expense') + exact : null,
  );
  const shops = useResource<Prices>(
    source && exact ? queryPath({ ...source, limit: 1 }, 'unit_price', 'payee') + exact : null,
  );
  const error = [products, daily, shops].find(r => r.error);
  if (error) return <Button onClick={error.retry}>{t('读取失败，点击重试')}</Button>;
  if (!selection) return <p role="status">{t('读取中…')}</p>;
  if (!selection.length || !name) return <p>{t('没有可比较的已知商品单价')}</p>;
  const pack = productPack(name);
  return (
    <Card title={t('商品比较')} className={s.product}>
      <Select
        aria-label={t('选择商品')}
        value={name}
        onChange={e => {
          page(0);
          update({ product: e.target.value });
        }}
      >
        {selection.map(p => (
          <option key={p.name} value={p.name}>
            {p.name}
          </option>
        ))}
      </Select>
      {daily.data && (
        <FinanceChart
          levelSeries
          chart={{
            id: chart.id + '-prices',
            type: 'line',
            title: t('每日加权均价'),
            unit: chart.unit,
            from: chart.from,
            to: chart.to,
            metric: 'unit_price',
            data: daily.data.data,
          }}
        />
      )}
      {!!shops.data?.data.length && (
        <PagedList items={shops.data.data}>
          {row => (
            <div className={s.row}>
              <span>{row.name || t('未识别交易对方')}</span>
              <Money value={Math.round(row.value * 100)} />
              {pack && (
                <span>
                  <Money value={Math.round((row.value * 100) / pack.size)} /> /{' '}
                  {pack.unit === 'piece' ? t('件') : pack.unit}
                </span>
              )}
            </div>
          )}
        </PagedList>
      )}
      {daily.data && (
        <EntryRows rows={daily.data.rows} total={daily.data.totals.count} offset={offset} onPage={page} />
      )}
    </Card>
  );
}
