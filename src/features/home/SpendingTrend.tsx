'use client';
import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Card, Button, Money } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import { comparisonRanges, cumulative } from '@/lib/period-insights';
import type { LedgerReport } from '@/lib/ledger-types';
import s from './home.module.css';

export function SpendingTrend({
  month,
  today,
  report,
  book,
  onOpen,
}: {
  month: string;
  today: string;
  report: LedgerReport;
  book: string;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const { current, previous } = comparisonRanges(month, today);
  const [prior, setPrior] = useState<LedgerReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, pick] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ from: previous.from, to: previous.to, limit: '1' });
    fetch('/api/books/' + book + '/report?' + query, { signal: controller.signal })
      .then(async r => {
        if (!r.ok) throw new Error();
        const data = await r.json();
        if (!controller.signal.aborted) setPrior(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [book, previous.from, previous.to, report]);
  const now = cumulative(report.daily, current);
  const then = prior?.totals.count ? cumulative(prior.daily, previous) : [];
  const days = Math.max(now.length, then.length) - 1;
  const i = picked === null ? now.length - 1 : Math.min(picked, now.length - 1);
  const end = Math.min(i, then.length - 1);
  const hi = Math.max(...now, ...then, 1),
    lo = Math.min(...now, ...then);
  const x = (day: number) => (day * 480) / days;
  const y = (v: number) => 105 - (96 * (v - lo)) / (hi - lo);
  const points = (values: number[]) => values.map((v, d) => x(d) + ',' + y(v)).join(' ');
  const delta = now[i] - then[end];
  const dayTotal = report.daily.find(d => d.date === today);
  return (
    <Card className={s.trend}>
      <div className={s.trendHeading}>
        <h2>{t('累计净支出')}</h2>
        <Button size="sm" variant="ghost" onClick={onOpen}>
          {t('收支分析')}
          <ChevronRight size={16} />
        </Button>
      </div>
      <div className={s.legend} aria-live="polite">
        <span>
          {month.slice(5)}/{String(i).padStart(2, '0')} <Money value={now[i]} />
        </span>
        {then.length > 0 && (
          <span>
            {previous.from.slice(5, 7)}/{String(end).padStart(2, '0')} <Money value={then[end]} />
          </span>
        )}
      </div>
      <div className={s.plot}>
        <svg viewBox="0 0 480 114" preserveAspectRatio="none" aria-hidden="true">
          {[9, 57, 105].map(h => (
            <path key={h} d={'M0 ' + h + 'H480'} stroke="var(--line)" strokeDasharray="3 4" />
          ))}
          {lo < 0 && <path d={'M0 ' + y(0) + 'H480'} stroke="var(--line-strong)" />}
          {then.length > 0 && (
            <polyline
              fill="none"
              stroke="var(--chart-3)"
              strokeWidth="2"
              strokeDasharray="5 5"
              points={points(then)}
            />
          )}
          <polygon
            points={'0,105 ' + points(now) + ' ' + x(now.length - 1) + ',105'}
            fill="var(--accent)"
            opacity=".06"
          />
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth="3"
            strokeLinejoin="round"
            points={points(now)}
          />
          <line x1={x(i)} x2={x(i)} y1={y(now[i])} y2="110" stroke="var(--accent)" strokeDasharray="3 2" />
          <circle cx={x(i)} cy={y(now[i])} r="4" fill="var(--accent)" />
        </svg>
        <input
          type="range"
          aria-label={t('查看每日累计净支出')}
          min="0"
          max={days}
          value={i}
          onChange={e => pick(Math.max(1, Math.min(now.length - 1, Number(e.target.value))))}
        />
      </div>
      <div className={s.trendCaption}>
        {then.length > 0 ? (
          <span>
            {t('较上月同期')} {delta > 0 ? '+' : ''}
            <Money value={delta} />
          </span>
        ) : (
          <span>{failed ? t('上月数据暂不可用') : !prior ? t('读取中…') : t('上月同期暂无记录')}</span>
        )}
        {month === today.slice(0, 7) && (
          <span>
            {t('今日净支出')} · {t('{0} 笔', [dayTotal?.count ?? 0])} <Money value={dayTotal?.expense ?? 0} />
            {!!dayTotal?.income && (
              <>
                {t('今日收入')} <Money value={dayTotal.income} />
              </>
            )}
          </span>
        )}
      </div>
    </Card>
  );
}
