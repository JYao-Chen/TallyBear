'use client';
import s from './InteractiveFinanceChart.module.css';
import { Button, Sheet } from '@/ui';
import { useEntryDetail } from './EntryDetailContext';
import { DetailSortSelect } from './DetailSortSelect';
import type { DetailSort } from '@/lib/detail-sort';
import { useContext, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ChartNoAxesColumn, ChartPie, ChartLine, ChevronRight, ArrowLeft } from 'lucide-react';
import { ChartTransactionDetail } from './ChartTransactionDetail';
import { CategoryIcons, SymbolIcon } from './VisualSelect';

import { useTheme } from './ThemeProvider';
import { useI18n } from './LanguageProvider';
import { shortChartLabel, chartAmount } from '@/lib/chart-labels';
import type { ChartArtifact } from '@/server/finance-agent';
import { LIST_PAGE_SIZE } from '@/lib/pagination';
import { chartDetailParams } from '@/lib/finance-query';
const palette = Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`);
export function FinanceChart({
  chart,
  valueLabel,
  levelSeries = false,
  onSelect,
  drill,
}: {
  chart: ChartArtifact;
  valueLabel?: string;
  levelSeries?: boolean;
  drill?: {
    point: { name: string; value: number } | null;
    choose: (point: { name: string; value: number } | null) => void;
  };
  onSelect?: (point: { name: string; value: number }) => void;
}) {
  const { reduceMotion } = useTheme();
  const animation = {
    isAnimationActive: !reduceMotion && chart.data.length <= 100,
    animationDuration: 260,
    animationBegin: 0,
  };
  const openEntry = useEntryDetail();
  const categories = useContext(CategoryIcons);
  const [sort, setSort] = useState<DetailSort>('date_desc');
  const { t, locale } = useI18n();
  const [type, setType] = useState<ChartArtifact['type']>(),
    [localPoint, chooseLocal] = useState<{ name: string; value: number } | null>(null),
    [result, setResult] = useState<any>(null),
    [error, setError] = useState(''),
    [offset, setOffset] = useState(0),
    [detail, setDetail] = useState<any>(null);
  const point = drill ? drill.point : localPoint,
    setPoint = drill ? drill.choose : chooseLocal;
  const money = (n: number) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: chart.unit || 'CNY' }).format(n);
  const canDrill = !!onSelect || (!!chart.dimension && !!chart.books?.length);
  const quantity = chart.metric === 'quantity',
    itemMetric = ['item_amount', 'unit_price', 'quantity'].includes(chart.metric || '');
  const format = (n: number) =>
    quantity ? new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(n) : money(n);
  const metricLabel =
    valueLabel ||
    chart.valueLabel ||
    (quantity
      ? t('商品数量')
      : chart.metric === 'unit_price'
        ? t('按数量加权的商品单价')
        : chart.metric === 'item_amount'
          ? t('已记录商品小计')
          : chart.metric === 'income' || chart.dimension?.endsWith('_income')
            ? t('收入')
            : t('净支出'));
  const conditions = [
    chart.filters?.categories?.join('、') || chart.filters?.category,
    chart.filters?.query,
    chart.filters?.payee,
    chart.filters?.product,
    chart.filters?.platform,
  ]
    .filter(Boolean)
    .join(' · ');
  useEffect(() => {
    if (!point || !canDrill) return;
    const abort = new AbortController();
    setResult(null);
    setError('');
    const p = chartDetailParams(chart, point.name, offset, LIST_PAGE_SIZE);
    p.set('sort', sort);
    fetch(`/api/books/${chart.books![0]}/chart-details?${p}`, { signal: abort.signal })
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        return d;
      })
      .then(setResult)
      .catch(e => {
        if (!abort.signal.aborted) setError(e.message);
      });
    return () => abort.abort();
  }, [
    point,
    offset,
    sort,
    chart.from,
    chart.to,
    chart.dimension,
    chart.scope,
    chart.metric,
    JSON.stringify(chart.filters),
    chart.books?.join(','),
    canDrill,
  ]);
  const select = (d: any) => {
    if (!canDrill) return;
    const value = d?.payload || d;
    if (typeof value?.name === 'string') {
      const selected = { name: value.name, value: value.value };
      if (onSelect) {
        onSelect(selected);
        return;
      }
      setPoint(selected);
      setOffset(0);
      setDetail(null);
    }
  };
  const seriesColor =
    chart.dimension?.endsWith('_income') || chart.metric === 'income'
      ? 'var(--income)'
      : chart.dimension?.endsWith('_expense') ||
          (chart.metric === 'net_expense' && chart.dimension !== 'category')
        ? 'var(--expense)'
        : undefined;
  const color = (i: number) => seriesColor ?? palette[i % palette.length];
  const total = chart.data.reduce((n, d) => n + d.value, 0),
    negative = chart.data.some(d => d.value < 0),
    noPie = levelSeries || negative || quantity || chart.metric === 'unit_price';
  const dates = chart.dimension
    ? /^(daily|weekly|monthly)_/.test(chart.dimension)
    : chart.data.length > 0 && chart.data.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d.name));
  const [byDate, setByDate] = useState(false);
  const rows = chart.data
    .map((point, index) => ({ ...point, index }))
    .filter(d => levelSeries || d.value !== 0);
  const defaultType = levelSeries
    ? chart.type
    : dates
      ? chart.data.length >= 7 && rows.length * 2 >= chart.data.length
        ? 'line'
        : 'bar'
      : chart.type;
  const preferred = type ?? defaultType;
  rows.sort((a, b) => (dates && byDate ? a.name.localeCompare(b.name) : b.value - a.value));
  const actualType = preferred === 'pie' && noPie ? 'bar' : preferred;
  const tip = (
    <Tooltip
      isAnimationActive={!reduceMotion}
      contentStyle={{
        backgroundColor: 'var(--surface)',
        borderRadius: 'var(--radius-control)',
        border: '1px solid var(--line)',
        fontSize: 12,
        color: 'var(--ink)',
      }}
      itemStyle={{ color: 'var(--ink)' }}
      cursor={{ fill: 'var(--surface-sunk)', stroke: 'var(--line-strong)' }}
      formatter={v => [format(Number(v)), metricLabel]}
    />
  );
  return (
    <figure aria-label={chart.title} className={s.chart}>
      <figcaption>
        <div>
          <strong>{chart.title}</strong>
          <small>
            {chart.from} — {chart.to} · {quantity ? metricLabel : chart.unit} · {metricLabel}
          </small>
          {conditions && <small>{conditions}</small>}
          {itemMetric && <small>{t('仅按商品明细计算；整单优惠与手续费不摊入商品，缺失值不视为零。')}</small>}
          {chart.warnings
            ?.filter(w => w.startsWith('unknown'))
            .map(w => (
              <small key={w}>
                {
                  (
                    {
                      unknownAmounts: t('缺少小计'),
                      unknownQuantities: t('缺少数量'),
                      unknownPrices: t('缺少单价'),
                    } as Record<string, string>
                  )[w.split(':')[0]]
                }
                : {w.split(':')[1]}
              </small>
            ))}
        </div>
        <div className={s.chartViewToggle}>
          {(
            [
              ['pie', ChartPie, '环形图'],
              ['bar', ChartNoAxesColumn, '条形图'],
              ['line', ChartLine, '折线图'],
            ] as const
          ).map(([v, Icon, label]) => (
            <Button
              type="button"
              key={v}
              aria-label={t(label)}
              title={t(label)}
              aria-pressed={actualType === v}
              disabled={v === 'pie' && noPie}
              onClick={() => setType(v)}
            >
              <Icon size={17} />
            </Button>
          ))}
        </div>
      </figcaption>
      {!chart.data.length ? (
        <p>{t('此范围暂无记录')}</p>
      ) : (
        <>
          <div
            className={s.scrollPlot}
            key={actualType + chart.from + chart.to}
            role="group"
            aria-label={chart.title}
          >
            <div
              className={s.interactiveChartPlot}
              style={{
                minWidth:
                  actualType === 'pie'
                    ? 0
                    : Math.min(chart.data.length * (actualType === 'line' ? 15 : 27), 3000),
              }}
            >
              <ResponsiveContainer>
                {actualType === 'pie' ? (
                  <PieChart>
                    <Pie
                      data={chart.data}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="56%"
                      outerRadius="85%"
                      stroke="var(--surface)"
                      paddingAngle={chart.data.length > 1 ? 2 : 0}
                      onClick={select}
                      {...animation}
                      style={{ cursor: canDrill ? 'pointer' : 'default' }}
                    >
                      {chart.data.map((d, i) => (
                        <Cell key={d.name} fill={color(i)} />
                      ))}
                    </Pie>
                    {tip}
                  </PieChart>
                ) : actualType === 'line' ? (
                  <LineChart
                    data={chart.data}
                    onClick={(s: any) => {
                      if (s?.activePayload?.[0]) select(s.activePayload[0]);
                    }}
                  >
                    <CartesianGrid vertical={false} strokeDasharray="3 5" stroke="var(--line)" />
                    <XAxis
                      dataKey="name"
                      tickFormatter={shortChartLabel}
                      axisLine={{ stroke: 'var(--line-strong)' }}
                      tickLine={{ stroke: 'var(--line-strong)' }}
                      minTickGap={25}
                      tick={{ fontSize: 11, fill: 'var(--muted)' }}
                    />
                    <YAxis
                      width={55}
                      tickFormatter={chartAmount}
                      axisLine={{ stroke: 'var(--line-strong)' }}
                      tickLine={{ stroke: 'var(--line-strong)' }}
                      tick={{ fontSize: 11, fill: 'var(--muted)' }}
                    />
                    {tip}
                    <Line
                      dataKey="value"
                      stroke={color(0)}
                      strokeWidth={3}
                      dot={{ r: 3 }}
                      activeDot={{ r: 7, onClick: (_e: any, p: any) => select(p) }}
                      {...animation}
                    />
                  </LineChart>
                ) : (
                  <BarChart data={chart.data}>
                    <CartesianGrid vertical={false} strokeDasharray="3 5" stroke="var(--line)" />
                    <XAxis
                      dataKey="name"
                      tickFormatter={shortChartLabel}
                      axisLine={{ stroke: 'var(--line-strong)' }}
                      tickLine={{ stroke: 'var(--line-strong)' }}
                      minTickGap={25}
                      tick={{ fontSize: 11, fill: 'var(--muted)' }}
                    />
                    <YAxis
                      width={55}
                      tickFormatter={chartAmount}
                      axisLine={{ stroke: 'var(--line-strong)' }}
                      tickLine={{ stroke: 'var(--line-strong)' }}
                      tick={{ fontSize: 11, fill: 'var(--muted)' }}
                    />
                    {tip}
                    <Bar
                      dataKey="value"
                      radius={[6, 6, 0, 0]}
                      onClick={select}
                      {...animation}
                      cursor={canDrill ? 'pointer' : 'default'}
                    >
                      {chart.data.map((d, i) => (
                        <Cell key={d.name} fill={color(i)} />
                      ))}
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
          {dates && rows.length > 0 && (
            <Button aria-pressed={byDate} onClick={() => setByDate(v => !v)}>
              {t('按日期')}
            </Button>
          )}
          <div
            role="group"
            aria-label={t('图例')}
            className={
              chart.dimension === 'category' ? `${s.chartDataLegend} ${s.categoryLegend}` : s.chartDataLegend
            }
          >
            {(dates && !byDate ? rows.slice(0, 10) : rows).map(d => {
              const icon =
                chart.dimension === 'category' ? categories.find(c => c.name === d.name)?.icon : undefined;
              return (
                <Button type="button" key={d.name} disabled={!canDrill} onClick={() => select(d)}>
                  <i style={{ background: color(d.index) }} />
                  <span className={s.legendLabel}>
                    {icon && (
                      <span aria-hidden="true">
                        <SymbolIcon icon={icon} size={26} still />
                      </span>
                    )}
                    <span>{d.name || t('未填写')}</span>
                  </span>
                  <strong>{format(d.value)}</strong>
                  {actualType === 'pie' && total > 0 && (
                    <small>{((d.value / total) * 100).toFixed(1)}%</small>
                  )}
                  {canDrill && <ChevronRight size={14} />}
                </Button>
              );
            })}
          </div>
        </>
      )}
      {point && (
        <Sheet
          open
          closeLabel={t('关闭弹窗')}
          title={detail ? detail.title || detail.payee || t('账单明细') : point.name}
          onClose={() => {
            setPoint(null);
            setOffset(0);
            setDetail(null);
          }}
        >
          {detail ? (
            <>
              <Button variant="ghost" onClick={() => setDetail(null)}>
                <ArrowLeft size={16} />
                {t('返回列表')}
              </Button>
              <ChartTransactionDetail row={detail} money={money} />
            </>
          ) : (
            <>
              <p className={s.muted}>
                {metricLabel} {format(point.value)} · {t('以下为当前账目')}
              </p>
              <DetailSortSelect
                value={sort}
                valueLabel={quantity ? t('数量') : chart.metric === 'unit_price' ? t('单价') : undefined}
                onChange={v => {
                  setSort(v);
                  setOffset(0);
                }}
              />
              {error ? (
                <p role="alert">{error}</p>
              ) : !result ? (
                <p role="status">{t('正在加载…')}</p>
              ) : (
                <>
                  <p>
                    {t('当前合计')}{' '}
                    {itemMetric
                      ? result.totals.value == null
                        ? t('未知')
                        : format(Number(result.totals.value) / (quantity ? 1 : 100))
                      : money(
                          (chart.metric === 'income' || chart.dimension?.endsWith('income')
                            ? Number(result.totals.income)
                            : Number(result.totals.expense) - Number(result.totals.refund)) / 100,
                        )}{' '}
                    · {result.totals.count} {t('笔')}
                  </p>
                  <div className={s.chartDrillList}>
                    {result.rows.map((r: any) => (
                      <Button
                        type="button"
                        key={r.item_key || r.cost_row_key || r.id}
                        onClick={() => {
                          if (openEntry) {
                            openEntry(r);
                          } else setDetail(r);
                        }}
                      >
                        <span>
                          <strong>{r.item_name || r.title || r.payee || r.category}</strong>
                          <small>
                            {r.date?.slice(0, 10)} · {r.account_name}
                          </small>
                        </span>
                        <b>
                          {itemMetric
                            ? r[
                                quantity
                                  ? 'item_quantity'
                                  : chart.metric === 'unit_price'
                                    ? 'item_unit_price'
                                    : 'item_amount'
                              ] == null
                              ? t('未知')
                              : format(
                                  Number(
                                    r[
                                      quantity
                                        ? 'item_quantity'
                                        : chart.metric === 'unit_price'
                                          ? 'item_unit_price'
                                          : 'item_amount'
                                    ],
                                  ) / (quantity ? 1 : 100),
                                )
                            : money(((r.kind === 'refund' ? -1 : 1) * (r.matched_amount ?? r.amount)) / 100)}
                        </b>
                        <ChevronRight size={15} />
                      </Button>
                    ))}
                  </div>
                  <div className={s.chartDrillPages}>
                    <Button
                      disabled={!offset}
                      onClick={() => setOffset(v => Math.max(0, v - LIST_PAGE_SIZE))}
                    >
                      {t('上一页')}
                    </Button>
                    <Button
                      disabled={offset + LIST_PAGE_SIZE >= result.totals.count}
                      onClick={() => setOffset(v => v + LIST_PAGE_SIZE)}
                    >
                      {t('下一页')}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </Sheet>
      )}
    </figure>
  );
}
