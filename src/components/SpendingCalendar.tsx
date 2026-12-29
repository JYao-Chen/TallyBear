'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '@/ui';
import { type LedgerRow, type LedgerReport, monthRange } from '@/lib/ledger-types';
import { formatMoney } from '@/lib/deployment';
import { shiftMonth } from '@/lib/period-insights';
import { useI18n } from './LanguageProvider';
import { ReportEvidence } from './ReportEvidence';
import s from './SpendingCalendar.module.css';

export function SpendingCalendar({
  from,
  to,
  daily,
  book,
  query,
  onSelect,
}: {
  from: string;
  to: string;
  daily: LedgerReport['daily'];
  book: string;
  query: string;
  onSelect: (row: LedgerRow) => void;
}) {
  const { t, locale } = useI18n();
  const [month, select] = useState(from.slice(0, 7));
  const [date, open] = useState('');
  const { from: start, to: end } = monthRange(month);
  const byDay = new Map(daily.map(v => [v.date, v]));
  const scale = Math.max(
    1,
    ...daily.filter(d => d.date >= start && d.date <= end).map(d => Math.abs(d.expense)),
  );
  const offset = (new Date(start + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const labels = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const params = new URLSearchParams(query);
  params.set('from', date);
  params.set('to', date);
  return (
    <section className={s.calendar} aria-label={t('消费日历')}>
      <div className={s.nav}>
        <IconButton
          disabled={start <= from}
          label={t('上个月')}
          onClick={() => select(shiftMonth(month, -1))}
        >
          <ChevronLeft size={16} />
        </IconButton>
        <strong>
          {month} · {t('净支出')}
        </strong>
        <IconButton disabled={end >= to} label={t('下个月')} onClick={() => select(shiftMonth(month, 1))}>
          <ChevronRight size={16} />
        </IconButton>
      </div>
      <div className={s.grid}>
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{labels.format(new Date(Date.UTC(2024, 0, i + 1)))}</span>
        ))}
        {Array.from({ length: Number(end.slice(8)) }, (_, i) => {
          const day = month + '-' + String(i + 1).padStart(2, '0');
          const row = byDay.get(day);
          const value = row?.expense ?? 0;
          const tint = value < 0 ? 'var(--income)' : 'var(--expense)';
          const background = value
            ? 'color-mix(in srgb, ' +
              tint +
              ' ' +
              (6 + Math.round(Math.sqrt(Math.abs(value) / scale) * 29)) +
              '%,var(--surface))'
            : undefined;
          return (
            <button
              type="button"
              style={{ gridColumnStart: i === 0 ? offset + 1 : undefined, background }}
              key={day}
              aria-label={
                day +
                ' ' +
                t('净支出') +
                ' ' +
                formatMoney(value) +
                ' ' +
                t('收入') +
                ' ' +
                formatMoney(row?.income ?? 0)
              }
              disabled={!row || day < from || day > to}
              onClick={() => open(day)}
            >
              <span>{i + 1}</span>
              {row && (
                <strong>
                  {new Intl.NumberFormat(locale, {
                    maximumFractionDigits: 2,
                    notation: Math.abs(value) >= 100000 ? 'compact' : 'standard',
                  }).format(value / 100)}
                </strong>
              )}
              {!!row?.income && <i />}
            </button>
          );
        })}
      </div>
      {date && (
        <ReportEvidence
          title={date}
          query={params.toString()}
          book={book}
          onClose={() => open('')}
          onSelect={onSelect}
        />
      )}
    </section>
  );
}
