'use client';
import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Button, Card, Money } from '@/ui';
import { useI18n } from './LanguageProvider';
import { useResource } from '@/hooks/useResource';
import { monthRange, type LedgerReport, type LedgerRow } from '@/lib/ledger-types';
import s from './PeriodReview.module.css';

export function AnnualReview({
  book,
  query,
  report,
  evidence,
  onSelect,
}: {
  book: string;
  query: string;
  report: LedgerReport;
  evidence: (title: string, fields: Record<string, string>) => void;
  onSelect: (row: LedgerRow) => void;
}) {
  const { t, locale } = useI18n();
  const params = new URLSearchParams(query);
  const year = Number(params.get('from')!.slice(0, 4));
  const dayExpense = new Map(report.daily.map(v => [v.date, v.expense]));
  const peak = Math.max(1, ...dayExpense.values());
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = year + '-' + String(index + 1).padStart(2, '0');
    const range = monthRange(month);
    const daily = Array.from({ length: Number(range.to.slice(-2)) }, (_, d) => {
      const date = month + '-' + String(d + 1).padStart(2, '0');
      return { date, expense: dayExpense.get(date) ?? 0 };
    });
    return {
      month,
      range,
      label: new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
        new Date(range.from),
      ),
      daily,
      expense: daily.reduce((n, d) => n + d.expense, 0),
    };
  });
  const [active, choose] = useState(() => months.reduce((a, b) => (b.expense > a.expense ? b : a)).month);
  const current = months.find(m => m.month === active)!;
  params.delete('profile');
  params.set('offset', '0');
  const endpoint = 'books/' + book + '/report?';
  const old = new URLSearchParams(params);
  old.set('from', year - 1 + '-01-01');
  old.set('to', year - 1 + '-12-31');
  old.set('limit', '1');
  const prior = useResource<LedgerReport>(year > 1000 ? endpoint + old : null, report);
  const categories = new Map(report.categories.map(c => [c.name, c.value]));
  const last = new Map(prior.data?.categories.map(c => [c.name, c.value]));
  const changes = Array.from(new Set([...categories.keys(), ...last.keys()]), name => ({
    name,
    now: categories.get(name) ?? 0,
    change: (categories.get(name) ?? 0) - (last.get(name) ?? 0),
  }))
    .filter(c => c.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, 5);
  const includeExpenses = ['all', 'expense'].includes(params.get('kind') || 'all');
  params.set('kind', 'expense');
  params.set('sort', 'amount_desc');
  params.set('limit', '5');
  const top = useResource<LedgerReport>(includeExpenses ? endpoint + params : null, report);
  return (
    <>
      <Card title={t('年度消费地图')}>
        <div className={s.map}>
          {months.map(m => (
            <button
              key={m.month}
              type="button"
              aria-pressed={active === m.month}
              onClick={() => choose(m.month)}
            >
              <span>{m.label}</span>
              <span className={s.tiles} aria-hidden="true">
                {m.daily.map(d => (
                  <i
                    key={d.date}
                    style={
                      d.expense
                        ? {
                            background: d.expense < 0 ? 'var(--income)' : 'var(--accent)',
                            opacity: 0.22 + 0.78 * Math.sqrt(Math.min(1, Math.abs(d.expense) / peak)),
                          }
                        : undefined
                    }
                  />
                ))}
              </span>
              <Money value={m.expense} />
            </button>
          ))}
        </div>
        <button className={s.jump} type="button" onClick={() => evidence(current.month, current.range)}>
          <span>{t('查看 {0} 明细', [current.month])}</span>
          <ArrowUpRight size={16} />
        </button>
        <div className={s.days}>
          {current.daily.map((d, i) => (
            <button
              key={d.date}
              type="button"
              disabled={!dayExpense.has(d.date)}
              onClick={() => evidence(d.date, { from: d.date, to: d.date })}
            >
              <span>{i + 1}</span>
              {dayExpense.has(d.date) && <Money value={d.expense} />}
            </button>
          ))}
        </div>
      </Card>
      <Card title={t('分类同比变化')}>
        {prior.error ? (
          <Button onClick={prior.retry}>{t('读取失败，点击重试')}</Button>
        ) : prior.data?.totals.count ? (
          changes.length ? (
            changes.map(c => (
              <button
                key={c.name}
                type="button"
                className={s.jump}
                onClick={() =>
                  evidence(c.name, {
                    ...(!c.now ? { from: old.get('from')!, to: old.get('to')! } : {}),
                    groupField: 'category',
                    groupValue: c.name,
                  })
                }
              >
                <span>
                  {c.name}
                  <small>
                    {t('本年净支出')} <Money value={c.now} />
                  </small>
                </span>
                <Money tone="signed" value={c.change} />
                <ArrowUpRight size={16} />
              </button>
            ))
          ) : (
            <p>{t('各分类与上年相同')}</p>
          )
        ) : (
          <p>{prior.pending ? t('读取中…') : t('上年无可比记录')}</p>
        )}
        {includeExpenses && (
          <>
            <h3>{t('年度大额消费')}</h3>
            {top.error ? (
              <Button onClick={top.retry}>{t('读取失败，点击重试')}</Button>
            ) : (
              top.data?.rows.map(row => (
                <button
                  type="button"
                  className={s.jump}
                  key={row.cost_row_key ?? row.id}
                  onClick={() => onSelect(row)}
                >
                  <span>
                    {row.title || row.payee || row.category}
                    <small>{row.date}</small>
                  </span>
                  <Money value={row.amount} />
                  <ArrowUpRight size={16} />
                </button>
              ))
            )}
            {!top.data?.rows.length && !top.error && <p>{top.pending ? t('读取中…') : t('没有匹配结果')}</p>}
          </>
        )}
      </Card>
    </>
  );
}
