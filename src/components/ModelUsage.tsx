'use client';
import { useState } from 'react';
import { Button, Card, EmptyState, IconButton } from '@/ui';
import { RefreshCw } from 'lucide-react';
import { useResource } from '@/hooks/useResource';
import type { UsageSummary } from '@/server/model-usage';
import { monthRange } from '@/lib/ledger-types';
import { recordingDate } from '@/lib/entry-time';
import { ReportPeriodPicker } from './ReportPeriodPicker';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';
import s from './DataCenter.module.css';

const labels: Record<string, string> = {
  receipt: '图片识别',
  text: '文字识别',
  assistant: '财务助手',
  embedding: '向量检索',
  extraction: '记忆提取',
  judgment: '记忆判断',
};
export function ModelUsage() {
  const { t } = useI18n();
  const [range, set] = useState(() => monthRange(recordingDate().slice(0, 7)));
  const query = new URLSearchParams(range).toString();
  const { data, error, retry } = useResource<UsageSummary[]>('data/usage?' + query);
  const unknown = t('未返回');
  return (
    <Card
      title={t('我的模型用量')}
      className={s.log}
      action={
        <IconButton label={t('刷新用量')} onClick={retry}>
          <RefreshCw size={16} />
        </IconButton>
      }
    >
      <ReportPeriodPicker value={range} onChange={set} />
      {error ? (
        <Button onClick={retry}>{t('读取失败，点击重试')}</Button>
      ) : !data ? (
        <p role="status">{t('读取中…')}</p>
      ) : !data.length ? (
        <EmptyState title={t('所选期间暂无模型调用')} pose="thinking" />
      ) : (
        <PagedList items={data} resetKey={query}>
          {row => (
            <div className={s.line}>
              <div>
                <strong>
                  {row.day} · {t(labels[row.feature] || row.feature)}
                </strong>
                <br />
                {row.model}
              </div>
              <div>
                {t('调用 {0} 次，失败 {1} 次，平均 {2} 秒', [
                  row.calls,
                  row.failures,
                  (row.latency / 1000).toFixed(2),
                ])}
                <br />
                {t('输入 {0} · 输出 {1} · 合计 {2} tokens', [
                  row.input ?? unknown,
                  row.output ?? unknown,
                  row.total ?? unknown,
                ])}
                {row.observed < row.calls && (
                  <div>{t('{0} 次调用未返回用量', [row.calls - row.observed])}</div>
                )}
              </div>
              <strong>
                {t('服务商费用')} {row.cost === null ? unknown : row.cost + ' ' + row.currency}
              </strong>
            </div>
          )}
        </PagedList>
      )}
    </Card>
  );
}
