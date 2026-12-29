'use client';
import { Button } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import type { InteractiveProps } from './explorer';
export function AskAboutChart({ chart, onAsk }: InteractiveProps) {
  const { t } = useI18n();
  return (
    <>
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
    </>
  );
}
