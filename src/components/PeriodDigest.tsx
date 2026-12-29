'use client';
import { BearScene } from '@/ui/BearScene';
import { AnnualReview } from './AnnualReview';
import { downloadReport } from '@/lib/download-report';
import { useState } from 'react';
import { ArrowUpRight, Download } from 'lucide-react';
import { Button, Card, Money, Segmented, EmptyState } from '@/ui';
import { type LedgerReport, type LedgerRow, monthRange } from '@/lib/ledger-types';
import { formatMoney } from '@/lib/deployment';
import { financeChartData } from '@/lib/finance-chart-data';
import { useI18n } from './LanguageProvider';
import { ReportEvidence } from './ReportEvidence';
import { FinanceChart } from './InteractiveFinanceChart';
import { PagedList } from './PagedList';
import s from './PeriodReview.module.css';

export function PeriodDigest({
  book,
  query,
  report,
  onSelect,
}: {
  book: string;
  query: string;
  report: LedgerReport;
  onSelect: (row: LedgerRow) => void;
}) {
  const { t, currency } = useI18n();
  const [sort, order] = useState<'expense' | 'purchases' | 'average'>('expense');
  const [detail, show] = useState<{ title: string; query: string } | null>(null);
  const params = new URLSearchParams(query);
  const from = params.get('from')!,
    to = params.get('to')!;
  const monthly = from.slice(0, 7) !== to.slice(0, 7);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const annual = from.endsWith('-01-01') && to.endsWith('-12-31') && from.slice(0, 4) === to.slice(0, 4);
  const wholeMonth = from.endsWith('-01') && monthRange(from.slice(0, 7)).to === to;
  const title =
    days === 7 ? t('每周回顾') : annual ? t('年度回顾') : wholeMonth ? t('月度回顾') : t('收支回顾');
  const net = report.totals.expense - report.totals.refund;
  const sellers =
    report.groups
      ?.filter(g => g.dimension === 'payee' && g.purchases > 0 && g.name)
      .map(g => ({ ...g, average: Math.round(g.gross / g.purchases) }))
      .sort((a, b) => b[sort] - a[sort]) ?? [];
  const sources =
    report.groups
      ?.filter(g => g.dimension === 'category' && g.income > 0)
      .sort((a, b) => b.income - a.income) ?? [];
  const top = report.categories.filter(c => c.value > 0).sort((a, b) => b.value - a.value)[0];
  const peak = report.daily.filter(d => d.expense > 0).sort((a, b) => b.expense - a.expense)[0];
  const dates = financeChartData(report, monthly ? 'monthly_expense' : 'daily_expense', from, to);
  function evidence(label: string, fields: Record<string, string>) {
    const p = new URLSearchParams(query);
    for (const [key, value] of Object.entries(fields)) p.set(key, value);
    show({ title: label, query: p.toString() });
  }
  function period(name: string) {
    const range = monthly ? monthRange(name) : { from: name, to: name };
    evidence(name, { from: range.from < from ? from : range.from, to: range.to > to ? to : range.to });
  }
  const lines = [
    [t('收入'), report.totals.income],
    [t('净支出'), net],
    [t('退款'), report.totals.refund],
    [t('结余'), report.totals.income - net],
    [t('日均净支出'), Math.round(net / days)],
  ] as const;
  function download() {
    downloadReport('TallyBear-' + from + '-' + to, [
      title,
      from + ' – ' + to,
      ...lines.map(([label, n]) => label + ' ' + formatMoney(n)),
      '',
      t('费用分类'),
      ...report.categories.map(c => c.name + ' ' + formatMoney(c.value)),
      '',
      t('商家排行'),
      ...sellers.map(g => g.name + ' · ' + t('{0} 笔', [g.purchases]) + ' · ' + formatMoney(g.expense)),
      '',
      t('收入来源'),
      ...sources.map(g => g.name + ' ' + formatMoney(g.income)),
    ]);
  }
  if (!report.totals.count) return <EmptyState title={t('没有匹配结果')} />;
  return (
    <div className={s.digest}>
      <Card
        title={
          <>
            {(annual || wholeMonth) && <BearScene scene={annual ? 'year' : 'month'} />}
            {title}
          </>
        }
        action={
          <Button size="sm" variant="ghost" onClick={download}>
            <Download size={16} />
            {t('导出报告')}
          </Button>
        }
      >
        <div className={s.digestSummary}>
          {lines.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <Money value={value} />
            </div>
          ))}
        </div>
        {top && (
          <button
            type="button"
            className={s.jump}
            onClick={() => evidence(top.name, { groupField: 'category', groupValue: top.name })}
          >
            <span>
              {t('支出最多的分类')} · {top.name}
            </span>
            <Money value={top.value} />
            <ArrowUpRight size={16} />
          </button>
        )}
        {peak && (
          <button
            type="button"
            className={s.jump}
            onClick={() => evidence(peak.date, { from: peak.date, to: peak.date })}
          >
            <span>
              {t('支出最高的一天')} · {peak.date}
            </span>
            <Money value={peak.expense} />
            <ArrowUpRight size={16} />
          </button>
        )}
      </Card>
      {annual && (
        <AnnualReview
          key={query}
          book={book}
          query={query}
          report={report}
          evidence={evidence}
          onSelect={onSelect}
        />
      )}
      <FinanceChart
        chart={{
          id: 'digest-expense',
          type: 'bar',
          title: t(monthly ? '每月净支出' : '每日净支出'),
          from,
          to,
          unit: currency,
          data: dates,
        }}
        onSelect={p => period(p.name)}
      />
      {!!sellers.length && (
        <Card title={t('商家排行')}>
          <Segmented
            label={t('排序方式')}
            value={sort}
            onChange={order}
            options={[
              { value: 'expense', label: t('净支出') },
              { value: 'purchases', label: t('支出笔数') },
              { value: 'average', label: t('平均每笔') },
            ]}
          />
          <PagedList items={sellers} resetKey={sort + query}>
            {item => (
              <button
                type="button"
                className={s.jump}
                onClick={() => evidence(item.name, { groupField: 'payee', groupValue: item.name })}
              >
                <span>
                  {item.name}
                  <small>
                    {t('{0} 笔', [item.purchases])} · {t('平均每笔')} <Money value={item.average} />
                  </small>
                </span>
                <Money value={item.expense} />
                <ArrowUpRight size={16} />
              </button>
            )}
          </PagedList>
        </Card>
      )}
      {!!sources.length && (
        <Card title={t('收入来源')}>
          <PagedList items={sources}>
            {item => (
              <button
                type="button"
                className={s.jump}
                onClick={() =>
                  evidence(item.name, { groupField: 'category', groupValue: item.name, kind: 'income' })
                }
              >
                <span>{item.name || t('未命名')}</span>
                <Money value={item.income} />
                <ArrowUpRight size={16} />
              </button>
            )}
          </PagedList>
        </Card>
      )}
      {detail && <ReportEvidence {...detail} book={book} onSelect={onSelect} onClose={() => show(null)} />}
    </div>
  );
}
