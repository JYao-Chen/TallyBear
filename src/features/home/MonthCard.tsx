'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/LanguageProvider';
import { formatMoney } from '@/lib/deployment';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { budgetPace, shiftMonth } from '@/lib/period-insights';
import { monthRange } from '@/lib/ledger-types';
import type { FundsData } from '@/lib/wallet-funds';
import { pathForPage } from '@/lib/routes';
import { ChangingMoney } from '@/ui/ChangingMoney';
import { Bear, Card } from '@/ui';
import s from './home.module.css';

type Props = {
  month: string;
  today: string;
  onMonth: (month: string) => void;
  revision: number;
  /** Cents, allocation basis (按归属期). */
  income: number;
  netExpense: number;
  budget?: { amount: number; spent: number };
};

export function MonthCard({ month, today, onMonth, revision, income, netExpense, budget }: Props) {
  const { t, locale, currency } = useI18n();
  const money = (v: number) => formatMoney(v, { language: locale, currency });
  const [cash, setCash] = useState<{ month: string; value: number | null } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ ...monthRange(month), owner: 'personal' });
    fetch('/api/assets/funds?' + query, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Cash flow unavailable');
        const funds: FundsData = await response.json();
        if (!controller.signal.aborted) setCash({ month, value: funds.summary.flowChange });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCash({ month, value: null });
      });
    return () => controller.abort();
  }, [month, revision]);
  const cashValue = cash?.month === month ? cash.value : undefined;
  const pace = budgetPace(month, today, (budget?.amount ?? 0) - (budget?.spent ?? 0));
  const ratio = budget && budget.amount > 0 ? budget.spent / budget.amount : 0;
  return (
    <Card tone="accent" className={s.month} aria-label={t('本月概况')}>
      <div className={s.monthHead}>
        <div className={s.monthPicker}>
          <button type="button" aria-label={t('上个月')} onClick={() => onMonth(shiftMonth(month, -1))}>
            <ChevronLeft size={17} />
          </button>
          <button type="button" aria-label={t('回到本月')} onClick={() => onMonth(today.slice(0, 7))}>
            {t('{0} 年 {1} 月', month.split('-').map(Number))}
          </button>
          <button type="button" aria-label={t('下个月')} onClick={() => onMonth(shiftMonth(month, 1))}>
            <ChevronRight size={17} />
          </button>
        </div>
        <small>{t('当前账本 · 按归属期')}</small>
      </div>
      <div className={s.monthMain}>
        <span>{t('净支出')}</span>
        <ChangingMoney value={netExpense} />
      </div>
      <div className={s.pairs}>
        <div>
          <span className={s.or} style={{ color: 'inherit', opacity: 0.8 }}>
            {t('收入')}
          </span>
          <br />
          <ChangingMoney value={income} />
        </div>
        <div>
          <span className={s.or} style={{ color: 'inherit', opacity: 0.8 }}>
            {t('结余')}
          </span>
          <br />
          <ChangingMoney value={income - netExpense} />
        </div>
        <div>
          <span className={s.or} style={{ color: 'inherit', opacity: 0.8 }}>
            {t('现金净变化')}
          </span>
          <br />
          <strong aria-live="polite">
            {typeof cashValue === 'number' ? money(cashValue) : cashValue === null ? t('暂无法读取') : '—'}
          </strong>
          <small className={s.cashBasis}>{t('本人钱包 · 按交易日')}</small>
        </div>
      </div>
      {budget && budget.amount > 0 ? (
        <Link href={pathForPage('budget')} className={s.budget}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>
              {t('预算')} {money(budget.spent)} / {money(budget.amount)}
            </span>
            {pace && ratio <= 1 ? (
              <span>
                {t('日均可用')} {money(pace.daily)}
              </span>
            ) : ratio > 1 ? (
              <span>
                {t('超出预算')} {money(budget.spent - budget.amount)}
              </span>
            ) : (
              <Bear pose="cheer" size={24} />
            )}
          </div>
          <div className={`${s.bar} ${ratio > 1 ? s.over : ''}`} role="presentation">
            <span style={{ width: Math.max(0, Math.min(100, ratio * 100)) + '%' }} />
          </div>
        </Link>
      ) : (
        <Link className={s.monthLink} href={pathForPage('budget')}>
          {t('设置本月预算 →')}
        </Link>
      )}
    </Card>
  );
}
