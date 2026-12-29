'use client';
import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { ListFilter } from 'lucide-react';
import { Button } from '@/ui';
import type { InteractiveProps } from '@/features/analysis/explorer';
import { FinanceChart } from './InteractiveFinanceChart';
import { useI18n } from './LanguageProvider';
import s from './AnalysisExplorer.module.css';
class ChartBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
const Explorer = lazy(() => import('./AnalysisExplorer'));

export function ExplorableChart(props: InteractiveProps) {
  const { chart } = props;
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(!!props.saved || !!chart.panels?.length);
  const plot = <FinanceChart chart={chart} />;
  if (
    (!chart.data.length && !chart.filters) ||
    (!props.saved && !chart.panels?.length && chart.metric !== 'income')
  )
    return plot;
  return (
    <div className={s.explorable}>
      {expanded ? (
        <ChartBoundary key={chart.id} fallback={plot}>
          <Suspense fallback={plot}>
            <Explorer
              {...props}
              key={chart.id}
              chart={{
                ...chart,
                panels: chart.panels?.length ? chart.panels : ['filters', 'table'],
              }}
            />
          </Suspense>
        </ChartBoundary>
      ) : (
        plot
      )}
      <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
        <ListFilter size={16} />
        {expanded
          ? t('收起交互面板')
          : t(chart.panels?.length || props.saved ? '展开交互面板' : '查看数据表')}
      </Button>
    </div>
  );
}
