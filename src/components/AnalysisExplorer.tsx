'use client';
import { useState } from 'react';
import { createLibrary, defineComponent, Renderer, useRenderNode } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import Papa from 'papaparse';
import { Download } from 'lucide-react';
import { analysisProgram } from '@/lib/analysis-panels';
import {
  ExplorerContext,
  useExplorer,
  useExplorerState,
  type InteractiveProps,
} from '@/features/analysis/explorer';
import { AnalysisTools, ParametersView } from '@/features/analysis/AnalysisTools';
import {
  SeriesView,
  CompareView,
  TotalsView,
  DigestView,
  EvidenceView,
  ProductsView,
} from '@/features/analysis/ReportPanels';
import { amountToCents } from '@/server/model';
import { Button, Input, Money, Select } from '@/ui';
import { FinanceChart } from './InteractiveFinanceChart';
import { AskAboutChart } from '@/features/analysis/AskAboutChart';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';
import s from './AnalysisExplorer.module.css';

function BreakdownView() {
  const { chart, view, update, drill } = useExplorer();
  const { t, locale } = useI18n();
  const { search: q, order } = view;
  const rows = chart.data.filter(row => row.name.toLowerCase().includes(q.trim().toLowerCase()));
  if (order !== 'original') rows.sort((a, b) => (order === 'desc' ? b.value - a.value : a.value - b.value));
  function download() {
    const csv = Papa.unparse(
      {
        fields: [chart.title, chart.metric === 'quantity' ? t('数量') : chart.unit],
        data: rows.map(row => [row.name, row.value]),
      },
      { escapeFormulae: true },
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    link.download = 'TallyBear-' + chart.from + '-' + chart.to + '.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  }
  return (
    <section className={s.breakdown} aria-label={t('数据明细')}>
      <div className={s.controls}>
        <Input
          aria-label={t('筛选数据点')}
          placeholder={t('筛选数据点')}
          value={q}
          maxLength={200}
          onChange={e => update({ search: e.target.value })}
        />
        <Select
          aria-label={t('数值排序')}
          value={order}
          onChange={e => update({ order: e.target.value as typeof order })}
        >
          <option value="original">{t('原顺序')}</option>
          <option value="desc">{t('从高到低')}</option>
          <option value="asc">{t('从低到高')}</option>
        </Select>
      </div>
      {!rows.length && <p>{t('没有匹配结果')}</p>}
      <PagedList items={rows} pageSize={8} resetKey={q + '|' + order}>
        {row => (
          <Button
            className={s.entry}
            variant="ghost"
            disabled={!chart.books?.length || !chart.dimension}
            onClick={() => drill.choose(row)}
          >
            <span>{row.name || t('未命名')}</span>
            <strong>
              {chart.metric === 'quantity' ? (
                new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(row.value)
              ) : (
                <Money value={Math.round(row.value * 100)} />
              )}
            </strong>
          </Button>
        )}
      </PagedList>
      <Button variant="ghost" size="sm" disabled={!rows.length} onClick={download}>
        <Download size={16} />
        {t('导出筛选后的数据')}
      </Button>
    </section>
  );
}
function ScenarioView() {
  const { chart, view, update } = useExplorer();
  const { t } = useI18n();
  const points = chart.data.filter(p => p.value > 0);
  const [income, setIncome] = useState(view.income === undefined ? '' : String(view.income / 100));
  const [extra, setExtra] = useState(view.extra === undefined ? '' : String(view.extra / 100));
  const [invalid, flag] = useState(false);
  function adjust(income: string, extra: string) {
    setIncome(income);
    setExtra(extra);
    try {
      update({
        income: income ? amountToCents(income) : undefined,
        extra: extra ? amountToCents(extra) : undefined,
      });
      flag(false);
    } catch {
      flag(true);
    }
  }
  const rate = view.saving;
  const index = Math.max(
    0,
    points.findIndex(p => p.name === view.point),
  );
  const point = points[index];
  if (!point) return null;
  const cents = Math.round(point.value * 100);
  const saved = Math.round((cents * rate) / 100);
  return (
    <section className={s.scenario} aria-label={t('支出模拟')}>
      <div className={s.row}>
        <strong>{t('支出模拟')}</strong>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            update({ point: undefined, saving: 10, income: undefined, extra: undefined });
            setIncome('');
            setExtra('');
            flag(false);
          }}
        >
          {t('重置')}
        </Button>
      </div>
      <Select
        aria-label={t('选择模拟项目')}
        value={String(index)}
        onChange={e => update({ point: points[Number(e.target.value)].name })}
      >
        {points.map((p, i) => (
          <option key={i} value={i}>
            {p.name || t('未命名')}
          </option>
        ))}
      </Select>
      <label>
        {t('减少 {0}%', [rate])}
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={rate}
          onChange={e => update({ saving: Number(e.target.value) })}
        />
      </label>
      <div className={s.row}>
        <span>{t('原净支出')}</span>
        <Money value={cents} />
      </div>
      <div className={s.row} aria-live="polite">
        <span>
          {t('调整后')} <Money value={cents - saved} />
        </span>
        <strong>
          {t('可节省')} <Money value={saved} />
        </strong>
      </div>
      <div className={s.controls}>
        <label>
          {t('预计收入')}
          <Input inputMode="decimal" value={income} onChange={e => adjust(e.target.value, extra)} />
        </label>
        <label>
          {t('额外购买')}
          <Input inputMode="decimal" value={extra} onChange={e => adjust(income, e.target.value)} />
        </label>
      </div>
      {invalid ? (
        <p role="alert">{t('请输入有效金额')}</p>
      ) : (
        view.income !== undefined && (
          <div className={s.row}>
            <strong>{t('模拟结余')}</strong>
            <Money
              value={
                view.income -
                Math.round(chart.data.reduce((sum, p) => sum + p.value, 0) * 100) +
                saved -
                (view.extra ?? 0)
              }
            />
          </div>
        )
      )}
    </section>
  );
}

const Plot = defineComponent({
  name: 'Plot',
  description: 'Verified financial chart',
  props: z.object({}),
  component: function PlotView() {
    const { chart, resource, view, drill } = useExplorer();
    return view.range && !resource.data ? null : (
      <FinanceChart key={JSON.stringify(view.range)} chart={chart} drill={drill} />
    );
  },
});
const Breakdown = defineComponent({
  name: 'Breakdown',
  description: 'Sortable chart data',
  props: z.object({}),
  component: BreakdownView,
});
const Savings = defineComponent({
  name: 'Savings',
  description: 'Read-only spending scenario',
  props: z.object({}),
  component: ScenarioView,
});
const Parameters = defineComponent({
  name: 'Parameters',
  description: 'Scoped query parameters',
  props: z.object({}),
  component: ParametersView,
});
const Totals = defineComponent({
  name: 'Totals',
  description: 'Verified totals',
  props: z.object({}),
  component: TotalsView,
});
const Trend = defineComponent({
  name: 'Trend',
  description: 'Time series',
  props: z.object({}),
  component: () => <SeriesView group="trend" />,
});
const Comparison = defineComponent({
  name: 'Comparison',
  description: 'Compare prior period',
  props: z.object({}),
  component: CompareView,
});
const Distribution = defineComponent({
  name: 'Distribution',
  description: 'Category distribution',
  props: z.object({}),
  component: () => <SeriesView group="distribution" />,
});
const Entries = defineComponent({
  name: 'Entries',
  description: 'Entry evidence',
  props: z.object({}),
  component: EvidenceView,
});
const Products = defineComponent({
  name: 'Products',
  description: 'Price comparison',
  props: z.object({}),
  component: ProductsView,
});
const Digest = defineComponent({
  name: 'Digest',
  description: 'Adaptive period review',
  props: z.object({}),
  component: DigestView,
});
const Analysis = defineComponent({
  name: 'Analysis',
  description: 'Financial report',
  props: z.object({
    children: z.array(
      z.union([
        Plot.ref,
        Breakdown.ref,
        Savings.ref,
        Parameters.ref,
        Totals.ref,
        Trend.ref,
        Comparison.ref,
        Distribution.ref,
        Entries.ref,
        Products.ref,
        Digest.ref,
      ]),
    ),
  }),
  component: function AnalysisView({ props }) {
    const render = useRenderNode();
    return <div className={s.explorer}>{render(props.children)}</div>;
  },
});
export const analysisLibrary = createLibrary({
  components: [
    Analysis,
    Plot,
    Breakdown,
    Savings,
    Parameters,
    Totals,
    Trend,
    Comparison,
    Distribution,
    Entries,
    Products,
    Digest,
  ],
  root: 'Analysis',
});

export default function AnalysisExplorer(props: InteractiveProps) {
  const [failed, setFailed] = useState(false);
  const state = useExplorerState(props);
  const { chart, panels, view, resource } = state;
  const waiting = !!view.range && !resource.data;
  const program = analysisProgram(
    waiting ? panels.filter(p => p === 'filters') : panels,
    chart.metric === 'net_expense',
  );
  return failed ? (
    <FinanceChart chart={props.chart} />
  ) : (
    <ExplorerContext.Provider value={state}>
      <AnalysisTools />
      <Renderer
        response={program}
        library={analysisLibrary}
        isStreaming={!!props.streaming}
        onError={errors => {
          if (errors.length) setFailed(true);
        }}
      />
      {!waiting && <AskAboutChart chart={chart} onAsk={props.onAsk} />}
    </ExplorerContext.Provider>
  );
}
