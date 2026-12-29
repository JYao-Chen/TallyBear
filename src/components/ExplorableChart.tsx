'use client';
import { lazy, Suspense, useState } from 'react';
import { ListFilter } from 'lucide-react';
import { Button } from '@/ui';
import type { ChartArtifact } from '@/server/finance-agent';
import { FinanceChart } from './InteractiveFinanceChart';
import { useI18n } from './LanguageProvider';
import s from './AnalysisExplorer.module.css';
const Explorer = lazy(() => import('./AnalysisExplorer'));

export function ExplorableChart({
  chart,
  onAsk,
}: {
  chart: ChartArtifact;
  onAsk?: import('@/lib/finance-query').AskChart;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(!!chart.panels?.length);
  const plot = <FinanceChart chart={chart} />;
  if (!chart.data.length) return plot;
  return (
    <div className={s.explorable}>
      {expanded ? (
        <Suspense fallback={plot}>
          <Explorer
            key={chart.id}
            chart={{ ...chart, panels: chart.panels?.length ? chart.panels : ['table', 'scenario'] }}
          />
        </Suspense>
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
      {onAsk && chart.filters && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            onAsk(
              t('继续分析「{0}」从 {1} 到 {2} 的数据，并给出可核对的交易。', [
                chart.title,
                chart.from,
                chart.to,
              ]),
              {
                filters: {
                  ...chart.filters!,
                  from: chart.from,
                  to: chart.to,
                  bookIds: chart.books ?? chart.filters!.bookIds,
                },
                metric: chart.metric,
                dimension: chart.dimension as import('@/lib/finance-query').FinanceDimension,
              },
            )
          }
        >
          {t('追问这张图')}
        </Button>
      )}
    </div>
  );
}
