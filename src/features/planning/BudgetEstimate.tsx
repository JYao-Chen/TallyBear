'use client';
import { Button, Money } from '@/ui';
import { useResource } from '@/hooks/useResource';
import { useI18n } from '@/components/LanguageProvider';
import type { BudgetProjection } from '@/lib/planning';
import { PagedList } from '@/components/PagedList';
import s from './planning.module.css';
export function BudgetEstimate({ book, total, revision }: { book: string; total: number; revision: number }) {
  const { t } = useI18n();
  const { data, error, retry } = useResource<BudgetProjection>(
    'books/' + book + '/budget-projection',
    revision,
  );
  if (error)
    return (
      <Button onClick={retry}>
        {t(error)} · {t('重试')}
      </Button>
    );
  if (!data) return null;
  return (
    <details className={s.calendar}>
      <summary>
        {t('按消费速度预测月末支出')} · <Money value={data.expected} />
      </summary>
      <div className={s.row}>
        <span>{t('预算分类已记净支出')}</span>
        <Money value={data.posted} />
      </div>
      <div className={s.row}>
        <span>{t('本月剩余周期扣款')}</span>
        <Money value={data.fixed} />
      </div>
      <div className={s.row}>
        <span>{t('按当前日均推算后续弹性支出')}</span>
        <Money value={data.variable} />
      </div>
      <div className={s.row}>
        <span>{t('预计月末剩余')}</span>
        <Money value={total - data.expected} tone="signed" />
      </div>
      <p className={s.copy}>
        {t('只估算已设预算的分类。未来固定项仅含本人未暂停、未分摊的周期支出，不含其他成员的计划。')}
      </p>
      <PagedList items={data.schedules}>
        {item => (
          <div className={s.row}>
            <time>{item.date}</time>
            <span>{item.name}</span>
            <Money value={item.amount} />
          </div>
        )}
      </PagedList>
    </details>
  );
}
