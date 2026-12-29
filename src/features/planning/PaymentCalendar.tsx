'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, EmptyState, IconButton, Money } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import { monthRange } from '@/lib/ledger-types';
import { recordingDate } from '@/lib/entry-time';
import { advancePeriod } from '@/lib/period';
import { formatMoney } from '@/lib/deployment';
import { shiftMonth } from '@/lib/period-insights';
import { useResource } from '@/hooks/useResource';
import type { Forecast } from '@/lib/forecast';
import calendar from '@/components/SpendingCalendar.module.css';
import s from './planning.module.css';

export function PaymentCalendar({ revision }: { revision: unknown }) {
  const { t, locale } = useI18n();
  const [open, show] = useState(false),
    [month, select] = useState(() => recordingDate().slice(0, 7)),
    [day, choose] = useState('');
  const { data, error, retry } = useResource<Forecast>(open ? 'assets/forecast' : null, revision);
  const { from, to } = monthRange(month);
  const offset = (new Date(from + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const labels = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const events = data?.events.filter(e => e.date >= from && e.date <= to && e.amount < 0) ?? [];
  const end = data ? advancePeriod(data.today, 'day', 89) : '';
  function pick(next: string) {
    select(next);
    choose('');
  }
  return (
    <details className={s.calendar} onToggle={e => show(e.currentTarget.open)}>
      <summary>{t('未来九十天个人扣款日历')}</summary>
      {error ? (
        <Button onClick={retry}>{t('资金预测暂不可用，重试')}</Button>
      ) : !data ? (
        <p>{t('读取中…')}</p>
      ) : (
        <>
          <div className={calendar.nav}>
            <IconButton
              label={t('上个月')}
              onClick={() => pick(shiftMonth(month, -1))}
              disabled={from <= data.today}
            >
              <ChevronLeft size={16} />
            </IconButton>
            <strong>
              {month} · <Money value={events.reduce((n, e) => n - e.amount, 0)} />
            </strong>
            <IconButton label={t('下个月')} onClick={() => pick(shiftMonth(month, 1))} disabled={to >= end}>
              <ChevronRight size={16} />
            </IconButton>
          </div>
          <div className={calendar.grid}>
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i}>{labels.format(new Date(Date.UTC(2024, 0, i + 1)))}</span>
            ))}
            {Array.from({ length: Number(to.slice(8)) }, (_, i) => {
              const date = from.slice(0, 8) + String(i + 1).padStart(2, '0');
              const total = events.filter(e => e.date === date).reduce((n, e) => n - e.amount, 0);
              return (
                <button
                  key={date}
                  type="button"
                  aria-label={date + ' ' + formatMoney(total)}
                  style={{ gridColumnStart: i === 0 ? offset + 1 : undefined }}
                  disabled={!total}
                  aria-pressed={day === date}
                  onClick={() => choose(day === date ? '' : date)}
                >
                  {i + 1}
                  {total > 0 && (
                    <strong>
                      {new Intl.NumberFormat(locale, {
                        notation: 'compact',
                        maximumFractionDigits: 2,
                      }).format(total / 100)}
                    </strong>
                  )}
                </button>
              );
            })}
          </div>
          {!events.length ? (
            <EmptyState title={t('本月没有待扣款计划')} />
          ) : (
            events
              .filter(e => !day || e.date === day)
              .map((e, i) => (
                <div className={s.row} key={i}>
                  <time>{e.date}</time>
                  <span>
                    {e.name} ·{' '}
                    {t(
                      e.kind === 'installment'
                        ? '分期本金'
                        : e.kind === 'credit'
                          ? '信用账户还款'
                          : '周期支出',
                    )}
                  </span>
                  <Money value={-e.amount} />
                </div>
              ))
          )}
        </>
      )}
    </details>
  );
}
