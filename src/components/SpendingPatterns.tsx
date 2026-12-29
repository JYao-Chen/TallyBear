'use client';
import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button, Card, Input, Money, Select, EmptyState } from '@/ui';
import { useResource } from '@/hooks/useResource';
import { useI18n } from './LanguageProvider';
import { ReportEvidence } from './ReportEvidence';
import { FinanceChart } from './InteractiveFinanceChart';
import { SpendingCalendar } from './SpendingCalendar';
import { amountToCents } from '@/server/model';
import {
  bucketNames,
  daysBefore,
  quantile,
  sumBand,
  unusuallyHigh,
  type Bucket,
  type SpendingPatterns as Patterns,
} from '@/lib/spending-patterns';
import { priorRange, shiftMonth } from '@/lib/period-insights';
import { financeChartData } from '@/lib/finance-chart-data';
import { monthRange, type LedgerReport, type LedgerRow } from '@/lib/ledger-types';
import s from './SpendingPatterns.module.css';

type Profile = LedgerReport & { patterns: Patterns };
type Props = { book: string; query: string; report: LedgerReport; onSelect: (r: LedgerRow) => void };
function asAmount(text: string, fallback: number) {
  try {
    return text ? amountToCents(text) : fallback;
  } catch {
    return null;
  }
}
function headline(key: string, t: (s: string) => string) {
  if (/^\d\d$/.test(key)) return key + ':00 – ' + key + ':59';
  return t(bucketNames[key] || key);
}
export function SpendingPatterns({ book, query, report, onSelect }: Props) {
  const { t, currency } = useI18n();
  const [large, amount] = useState(''),
    [small, ceiling] = useState(''),
    [category, choose] = useState('');
  const [detail, show] = useState<{ query: string; title: string } | null>(null);
  const base = new URLSearchParams(query);
  const from = base.get('from')!,
    to = base.get('to')!,
    before = priorRange({ from, to });
  const prefix = 'books/' + book + '/report?';
  function params(extra: Record<string, string>) {
    const p = new URLSearchParams(query);
    p.set('limit', '1');
    p.set('offset', '0');
    for (const [key, value] of Object.entries(extra)) p.set(key, value);
    return p;
  }
  const current = useResource<Profile>(prefix + params({ profile: 'spending' }), report);
  const previous = useResource<Profile>(prefix + params({ profile: 'spending', ...before }), report);
  const historical = useResource<Profile>(
    prefix + params({ profile: 'spending', from: daysBefore(from, 90), to: daysBefore(from, 1) }),
    report,
  );
  const chosen = category || report.categories[0]?.name;
  const trendParams = chosen
    ? params({
        groupField: 'category',
        groupValue: chosen,
        from: shiftMonth(to.slice(0, 7), -11) + '-01',
        to,
      })
    : null;
  const trend = useResource<LedgerReport>(trendParams ? prefix + trendParams : null, report);
  const failed = [current, previous, historical, trend].find(v => v.error);
  if (failed)
    return (
      <Button onClick={failed.retry}>
        {t(failed.error)} · {t('重试')}
      </Button>
    );
  if (!current.data || !previous.data || !historical.data) return <p role="status">{t('读取中…')}</p>;
  const { amounts, buckets } = current.data.patterns;
  if (!amounts.length) return <EmptyState title={t('筛选范围内没有支出')} />;
  const big = asAmount(large, quantile(amounts, 0.9)!);
  const tiny = asAmount(small, quantile(amounts, 0.25)!);
  const threshold = unusuallyHigh(historical.data.patterns.amounts);
  function showBand(label: string, limit: number, high: boolean) {
    const totals = sumBand(amounts, n => (high ? n >= limit : n <= limit));
    return (
      <button
        type="button"
        className={s.row}
        disabled={!totals.count}
        onClick={() => {
          const key = high ? 'min' : 'max';
          const bound = base.get(key);
          const adjusted =
            bound === null ? limit : high ? Math.max(limit, Number(bound)) : Math.min(limit, Number(bound));
          show({
            title: t(label),
            query: params({
              kind: 'expense',
              [key]: String(adjusted),
              sort: high ? 'amount_desc' : 'amount_asc',
            }).toString(),
          });
        }}
      >
        <span>
          {t(label)}
          <small>
            {high ? '≥' : '≤'} <Money value={limit} /> · {t('{0} 笔', [totals.count])}
          </small>
        </span>
        <Money value={totals.amount} />
        <ChevronRight size={16} />
      </button>
    );
  }
  function group(field: Bucket['dimension']) {
    const list = buckets.filter(b => b.dimension === field);
    const max = Math.max(1, ...list.map(b => b.amount));
    return (
      <Card key={field} title={t(bucketNames[field])}>
        {field === 'fixed' && <p>{t('固定项包含已关联的周期扣款与分摊。其他支出未自动推定为固定。')}</p>}
        {field === 'habit' && (
          <p>
            {t('对比期')} {before.from} – {before.to}
          </p>
        )}
        {list.map(item => {
          const title =
            field === 'fixed' ? t(item.name === 'fixed' ? '固定项' : '其他支出') : headline(item.name, t);
          const prior = previous.data!.patterns.buckets.find(
            b => b.dimension === field && b.name === item.name,
          );
          return (
            <button
              className={s.row}
              key={item.name}
              type="button"
              onClick={() =>
                show({
                  title,
                  query: params({ kind: 'expense', bucket: field, bucketName: item.name }).toString(),
                })
              }
            >
              <span>
                {title}
                <small>
                  {t('{0} 笔', [item.count])}
                  {field === 'habit' && prior && (
                    <>
                      {' '}
                      · {t('上期')} <Money value={prior.amount} /> · {t('{0} 笔', [prior.count])}
                    </>
                  )}
                </small>
                <span className={s.bar}>
                  <span style={{ width: (100 * item.amount) / max + '%' }} />
                </span>
              </span>
              <Money value={item.amount} />
              <ChevronRight size={16} />
            </button>
          );
        })}
      </Card>
    );
  }
  return (
    <div className={s.grid}>
      <Card title={t('支出规模')}>
        <div className={s.thresholds}>
          <label>
            {t('大额下限')}
            <Input
              inputMode="decimal"
              value={large}
              placeholder={(quantile(amounts, 0.9)! / 100).toFixed(2)}
              onChange={e => amount(e.target.value)}
            />
          </label>
          <label>
            {t('小额上限')}
            <Input
              inputMode="decimal"
              value={small}
              placeholder={(quantile(amounts, 0.25)! / 100).toFixed(2)}
              onChange={e => ceiling(e.target.value)}
            />
          </label>
        </div>
        <p>{t('默认按当前支出金额的第 90 和第 25 百分位筛选。')}</p>
        {big !== null && tiny !== null && big >= tiny ? (
          <>
            {showBand('大额消费', big, true)}
            {showBand('小额累计', tiny, false)}
          </>
        ) : (
          <p role="alert">{t('请检查金额范围')}</p>
        )}
        {threshold !== null ? (
          <>
            {showBand('高于历史常见范围', threshold, true)}
            <p>{t('以此前 90 天同一筛选范围的支出为参考，标出超过上四分位数加 1.5 倍四分位距的记录。')}</p>
          </>
        ) : (
          <p>{t('此前 90 天不足八笔可比支出，暂不提示异常。')}</p>
        )}
      </Card>
      {chosen && trendParams && (
        <Card title={t('分类趋势')}>
          <Select aria-label={t('趋势分类')} value={chosen} onChange={e => choose(e.target.value)}>
            {report.categories.map(c => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </Select>
          {trend.data && (
            <FinanceChart
              levelSeries
              key={chosen}
              chart={{
                id: 'category-trend',
                type: 'line',
                from: trendParams.get('from')!,
                to,
                unit: currency,
                title: chosen,
                data: financeChartData(trend.data, 'monthly_expense', trendParams.get('from')!, to),
              }}
              onSelect={point => {
                const date = monthRange(point.name);
                const p = new URLSearchParams(trendParams);
                p.set('from', date.from);
                p.set('to', date.to < to ? date.to : to);
                p.set('kind', base.get('kind') === 'expense' ? 'expense' : 'net_expense');
                show({ title: chosen + ' · ' + point.name, query: p.toString() });
              }}
            />
          )}
        </Card>
      )}
      {group('week')}
      {group('fixed')}
      {group('habit')}
      {group('hour')}
      <Card title={t('消费日历')}>
        <SpendingCalendar
          from={from}
          to={to}
          daily={report.daily}
          book={book}
          query={query}
          onSelect={onSelect}
        />
      </Card>
      {detail && <ReportEvidence {...detail} book={book} onClose={() => show(null)} onSelect={onSelect} />}
    </div>
  );
}
