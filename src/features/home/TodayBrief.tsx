'use client';
import { useState } from 'react';
import { X, ChevronRight } from 'lucide-react';
import { Button, Money, IconButton } from '@/ui';
import { useResource } from '@/hooks/useResource';
import { useI18n } from '@/components/LanguageProvider';
import { advancePeriod } from '@/lib/period';
import type { LedgerReport } from '@/lib/ledger-types';
import type { Schedule } from '@/components/SchedulesPanel';
import type { Forecast } from '@/lib/forecast';
import s from './home.module.css';

export function TodayBrief({
  book,
  revision,
  scheduled,
  entries,
  onOpen,
  today,
  forecast,
}: {
  book: string;
  revision: number;
  forecast: ReturnType<typeof useResource<Forecast>>;
  scheduled: Schedule[];
  entries: number;
  today: string;
  onOpen: (
    page: 'drafts' | 'renewal' | 'installments' | 'accounts' | 'jobs' | 'reconcile' | 'refunds',
  ) => void;
}) {
  const { t } = useI18n();
  const summary = useResource<{ refunds: number; pending: number; tasks: number }>(
    'books/' + book + '/brief',
    revision,
  );

  const limit = advancePeriod(today, 'day', 6);
  const soon =
    forecast.data?.events.filter(e => e.date <= limit && (e.kind === 'credit' || e.kind === 'installment')) ??
    [];
  const due = scheduled.filter(d => !d.paused && d.next_date <= limit);
  const rows: [Parameters<typeof onOpen>[0], string, number][] = [
    ['drafts', t('待核对草稿'), entries],
    ['reconcile', t('对账待处理'), summary.data?.pending || 0],
    ['refunds', t('待关联退款'), summary.data?.refunds || 0],
    ['jobs', t('进行中的识别'), summary.data?.tasks || 0],
    ['installments', t('逾期分期本金'), forecast.data?.overdue || 0],
  ];
  if (!soon.length && !due.length && !rows.some(r => r[2]) && !summary.error && !forecast.error) return null;
  return (
    <section className={s.note}>
      <div>
        <h2>{t('今日待办')}</h2>
        <div className={s.tasks}>
          {rows
            .filter(r => r[2])
            .map(([key, label, value]) => (
              <Button variant="ghost" key={key} onClick={() => onOpen(key)}>
                {label}
                <span>
                  {key === 'installments' ? <Money value={value} /> : value} <ChevronRight size={14} />
                </span>
              </Button>
            ))}
          {due.slice(0, 3).map(d => (
            <Button key={d.id} variant="ghost" onClick={() => onOpen('renewal')}>
              <span>
                {d.next_date} · {d.name}
              </span>
              <Money value={d.value.amount} />
            </Button>
          ))}
          {due.length > 3 && <Button onClick={() => onOpen('renewal')}>{t('查看全部周期账单')}</Button>}
          {soon.map((event, i) => (
            <Button
              key={i}
              variant="ghost"
              onClick={() => onOpen(event.kind === 'credit' ? 'accounts' : 'installments')}
            >
              <span>
                {event.date} · {event.name}
              </span>
              <Money value={-event.amount} />
            </Button>
          ))}
          {summary.error && <Button onClick={summary.retry}>{t('重试读取待办')}</Button>}
          {forecast.error && <Button onClick={forecast.retry}>{t('资金预测暂不可用，重试')}</Button>}
        </div>
      </div>
    </section>
  );
}

export function HomeInsight({
  report,
  month,
  user,
  book,
  onOpen,
  topics,
}: {
  topics: { merchants: boolean; categories: boolean };
  report: LedgerReport;
  month: string;
  user: string;
  book: string;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const key = 'tallybear:insight:' + user + ':' + book + ':' + month;
  const [dismissed, hide] = useState(() => {
    try {
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  if (dismissed || !report.totals.count) return null;
  const frequent =
    topics.merchants &&
    report.groups
      ?.filter(g => g.dimension === 'payee' && g.name && g.purchases >= 3)
      .sort((a, b) => b.purchases - a.purchases)[0];
  const category = topics.categories ? report.categories.find(c => c.value > 0) : undefined;
  if (!category && !frequent) return null;
  return (
    <section className={s.note}>
      <div>
        <h2>{t('消费发现')}</h2>
        <p>
          {frequent ? (
            <>
              {t('本月在 {0} 消费 {1} 笔，净支出', [frequent.name, frequent.purchases])}{' '}
              <Money value={frequent.expense} />
            </>
          ) : (
            <>
              {t('本月支出最多的分类是 {0}', [category!.name])} <Money value={category!.value} />
            </>
          )}
        </p>
      </div>
      <Button size="sm" onClick={onOpen}>
        {t('查看分析')}
      </Button>
      <IconButton
        label={t('暂时忽略')}
        onClick={() => {
          hide(true);
          try {
            sessionStorage.setItem(key, '1');
          } catch {}
        }}
      >
        <X size={15} />
      </IconButton>
    </section>
  );
}
