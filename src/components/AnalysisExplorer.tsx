'use client';
import { createContext, useContext, useState } from 'react';
import { createLibrary, defineComponent, Renderer, useRenderNode } from '@openuidev/react-lang';
import { z } from 'zod/v4';
import Papa from 'papaparse';
import { Download } from 'lucide-react';
import { analysisProgram } from '@/lib/analysis-panels';
import type { ChartArtifact } from '@/server/finance-agent';
import { Button, Input, Money, Select } from '@/ui';
import { FinanceChart } from './InteractiveFinanceChart';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';
import s from './AnalysisExplorer.module.css';

const Chart = createContext<ChartArtifact | null>(null);
function BreakdownView() {
  const chart = useContext(Chart)!;
  const { t, locale } = useI18n();
  const [q, setQuery] = useState('');
  const [order, setOrder] = useState('original');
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
          onChange={e => setQuery(e.target.value)}
        />
        <Select aria-label={t('数值排序')} value={order} onChange={e => setOrder(e.target.value)}>
          <option value="original">{t('原顺序')}</option>
          <option value="desc">{t('从高到低')}</option>
          <option value="asc">{t('从低到高')}</option>
        </Select>
      </div>
      {!rows.length && <p>{t('没有匹配结果')}</p>}
      <PagedList items={rows} pageSize={8} resetKey={q + '|' + order}>
        {row => (
          <div className={s.row}>
            <span>{row.name || t('未命名')}</span>
            <strong>
              {chart.metric === 'quantity' ? (
                new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(row.value)
              ) : (
                <Money value={Math.round(row.value * 100)} />
              )}
            </strong>
          </div>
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
  const chart = useContext(Chart)!;
  const { t } = useI18n();
  const points = chart.data.filter(p => p.value > 0);
  const [index, select] = useState(0),
    [rate, setRate] = useState(10);
  const point = points[index] || points[0];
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
            select(0);
            setRate(10);
          }}
        >
          {t('重置')}
        </Button>
      </div>
      <Select
        aria-label={t('选择模拟项目')}
        value={String(index)}
        onChange={e => select(Number(e.target.value))}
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
          onChange={e => setRate(Number(e.target.value))}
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
    </section>
  );
}

const Plot = defineComponent({
  name: 'Plot',
  description: 'Verified financial chart',
  props: z.object({}),
  component: function PlotView() {
    return <FinanceChart chart={useContext(Chart)!} />;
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
const Analysis = defineComponent({
  name: 'Analysis',
  description: 'Financial report',
  props: z.object({ children: z.array(z.union([Plot.ref, Breakdown.ref, Savings.ref])) }),
  component: function AnalysisView({ props }) {
    const render = useRenderNode();
    return <div className={s.explorer}>{render(props.children)}</div>;
  },
});
export const analysisLibrary = createLibrary({
  components: [Analysis, Plot, Breakdown, Savings],
  root: 'Analysis',
});
export default function AnalysisExplorer({ chart }: { chart: ChartArtifact }) {
  const [failed, setFailed] = useState(false);
  const program = analysisProgram(chart.panels ?? [], chart.metric === 'net_expense');
  return failed ? (
    <FinanceChart chart={chart} />
  ) : (
    <Chart.Provider value={chart}>
      <Renderer
        response={program}
        library={analysisLibrary}
        isStreaming={false}
        onError={errors => {
          if (errors.length) setFailed(true);
        }}
      />
    </Chart.Provider>
  );
}
