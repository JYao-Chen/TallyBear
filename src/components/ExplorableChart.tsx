'use client';
import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { ListFilter } from 'lucide-react';
import { Button } from '@/ui';
import type { InteractiveProps } from '@/features/analysis/explorer';
import { AskAboutChart } from '@/features/analysis/AskAboutChart';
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
  const { chart, onAsk } = props;
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(!!props.saved || !!chart.panels?.length);
  const plot = <FinanceChart chart={chart} />;
  if (!chart.data.length && !chart.filters) return plot;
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
                panels: chart.panels?.length ? chart.panels : ['filters', 'table', 'scenario'],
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
          : chart.metric === 'net_expense'
            ? t('查看数据与支出模拟')
            : t('查看数据表')}
      </Button>
      {!expanded && <AskAboutChart chart={chart} onAsk={onAsk} />}
    </div>
  );
}
