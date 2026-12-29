'use client';
import { createContext, useContext, useState } from 'react';
import { useResource } from '@/hooks/useResource';
import { financeQueryParams, financeQuerySchema, chartKind, type FinanceQuery } from '@/lib/finance-query';
import {
  analysisPanels,
  verifiedPanels,
  viewSchema,
  type AnalysisPanel,
  type AnalysisView,
  type ViewSource,
} from '@/lib/analysis-panels';
import type { ChartArtifact } from '@/server/finance-agent';
import type { LedgerReport, LedgerRow } from '@/lib/ledger-types';
import { financeChartData } from '@/lib/finance-chart-data';
import { api } from '@/lib/client-api';
import { useI18n } from '@/components/LanguageProvider';

export type Point = { name: string; value: number };
export type ItemRow = LedgerRow & {
  item_name: string;
  item_quantity: number | null;
  item_unit_price: number | null;
  item_amount: number | null;
  item_key: string;
};
type Results = LedgerReport & { data?: Point[] };
export type InteractiveProps = {
  chart: ChartArtifact;
  saved?: AnalysisView;
  source?: ViewSource;
  streaming?: boolean;
  onAsk?: import('@/lib/finance-query').AskChart;
  onSaved?: (id: string, view: AnalysisView) => void;
};

export function pointsFor(report: LedgerReport, dimension: string, query: FinanceQuery, income: boolean) {
  const series = income
    ? {
        ...report,
        categories: (report.groups || [])
          .filter(g => g.dimension === 'category')
          .map(g => ({ name: g.name, value: g.income })),
        groups: report.groups?.map(g => ({ ...g, expense: g.income })),
      }
    : report;
  return financeChartData(series, dimension, query.from, query.to);
}
export function queryPath(query: FinanceQuery, metric?: string, dimension?: string) {
  const params = financeQueryParams(query);
  if (metric) params.set('metric', metric);
  if (dimension) params.set('dimension', dimension);
  return 'books/' + query.bookIds![0] + '/chart-details?' + params;
}

const prices = new Set(['item_amount', 'unit_price', 'quantity']);
export function useExplorerState({
  chart: original,
  source,
  saved,
  onAsk,
  onSaved,
  streaming,
}: InteractiveProps) {
  const { t } = useI18n();
  const [view, replace] = useState<AnalysisView>(() => {
    const previous = viewSchema.safeParse(saved);
    return previous.success ? previous.data : viewSchema.parse({ panels: verifiedPanels(original.panels) });
  });
  const [persist, mark] = useState<'ready' | 'saving' | 'saved'>('ready');
  const [message, warn] = useState('');
  const [offset, page] = useState(0);
  const [point, choose] = useState<Point | null>(null);
  const item = prices.has(original.metric ?? '');
  const income = original.metric === 'income' || !!original.dimension?.endsWith('_income');
  function update(change: Partial<AnalysisView>) {
    if ('range' in change) page(0);
    replace(old => ({ ...old, ...change }));
    mark('ready');
    warn('');
  }
  const dimension = original.dimension ?? 'category';
  const safe =
    original.filters &&
    financeQuerySchema.safeParse({
      ...original.filters,
      bookIds: original.books || original.filters.bookIds,
    });
  const base = safe?.success && safe.data.bookIds?.length ? safe.data : undefined;
  const query = base
    ? {
        ...base,
        ...(view.range ? { ...view.range, min: view.range.min, max: view.range.max, category: '' } : {}),
        kind: chartKind(base.kind, income) as FinanceQuery['kind'],
        offset,
        limit: 10,
      }
    : undefined;
  const available = analysisPanels.filter(key => {
    if (key === 'scenario') return original.metric === 'net_expense';
    if (key === 'table') return true;
    if (!query) return false;
    if (key === 'product') return !income && query.scope === 'books';
    if (item) return ['filters', 'details'].includes(key);
    if (key === 'report') return !income;
    return true;
  });
  const panels = verifiedPanels(view.panels).filter(p => available.includes(p));
  const refresh =
    !!view.range ||
    panels.some(p => ['summary', 'details', 'trend', 'compare', 'distribution', 'report'].includes(p));
  const path =
    query && refresh
      ? queryPath(query, item ? original.metric : undefined, item ? dimension : undefined)
      : null;
  const resource = useResource<Results>(path);
  const { data } = resource;
  const active = !!(query && view.range && data);
  const series =
    active && data && query ? (item ? data.data : pointsFor(data, dimension, query, income)) : undefined;
  const chart: ChartArtifact =
    series && query
      ? {
          ...original,
          title:
            t('筛选结果') +
            ' · ' +
            t(
              (
                {
                  category: '分类',
                  payee: '商家',
                  product: '商品',
                  platform: '平台',
                  account: '资金账户',
                } as Record<string, string>
              )[dimension] ?? (income ? '收入' : '净支出'),
            ),
          from: query.from,
          to: query.to,
          filters: query,
          data: series,
          type: original.type === 'pie' && series.some(p => p.value < 0) ? 'bar' : original.type,
        }
      : original;
  async function save() {
    if (!source || streaming) return;
    mark('saving');
    warn('');
    try {
      await api('books/' + source.book + '/chat', 'POST', {
        operation: 'save_view',
        kind: source.kind,
        id: source.id,
        chart: original.id,
        view,
      });
      onSaved?.(original.id, view);
      mark('saved');
    } catch (e) {
      warn((e as Error).message);
      mark('ready');
    }
  }
  return {
    original,
    source,
    streaming,
    onAsk,
    chart,
    base,
    query,
    view,
    update,
    save,
    drill: { point, choose },
    persist,
    message,
    panels,
    available,
    resource,
    item,
    income,
    page,
  };
}
export const ExplorerContext = createContext<ReturnType<typeof useExplorerState> | null>(null);
export function useExplorer() {
  return useContext(ExplorerContext)!;
}
export const panelTitles: Record<AnalysisPanel, string> = {
  table: '数据明细',
  filters: '调整筛选条件',
  summary: '金额汇总',
  details: '查看交易',
  trend: '趋势',
  compare: '上期对比',
  distribution: '分类分布',
  product: '商品比较',
  report: '收支回顾',
  scenario: '支出模拟',
};
