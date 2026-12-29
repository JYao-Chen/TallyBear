'use client';
import { useResource } from '@/hooks/useResource';
import { useState } from 'react';
import { ResponsiveContainer, LineChart, Line, Tooltip, XAxis, YAxis, ReferenceLine } from 'recharts';
import { ChevronDown } from 'lucide-react';
import { Button, Card, Input, Money, Segmented, Stat } from '@/ui';
import { amountToCents } from '@/server/model';
import { formatMoney } from '@/lib/deployment';
import { simulateForecast, type Forecast } from '@/lib/forecast';
import { useTheme } from './ThemeProvider';
import { useI18n } from './LanguageProvider';
import { PagedList } from './PagedList';
import s from './CashForecast.module.css';

function cents(text: string) {
  if (!text) return 0;
  try {
    return amountToCents(text);
  } catch {
    return null;
  }
}
export function CashForecast({ revision }: { revision: unknown }) {
  return <ForecastPanel resource={useResource<Forecast>('assets/forecast', revision)} />;
}
export function ForecastPanel({ resource }: { resource: ReturnType<typeof useResource<Forecast>> }) {
  const { t } = useI18n();
  const { reduceMotion } = useTheme();
  const [days, setDays] = useState('30'),
    [open, show] = useState(false);
  const [cut, setCut] = useState(0);
  const [reserve, setReserve] = useState(''),
    [extra, setExtra] = useState('');
  const { data, error, retry } = resource;
  if (error) return <Button onClick={retry}>{t('资金预测暂不可用，重试')}</Button>;
  if (!data)
    return (
      <div className={s.wait} aria-busy="true">
        {t('读取中…')}
      </div>
    );
  const savings = cents(reserve),
    purchase = cents(extra);
  const result =
    savings === null || purchase === null
      ? null
      : simulateForecast(data, Number(days), savings, purchase, cut);
  return (
    <Card className={s.card}>
      <button type="button" aria-expanded={open} className={s.toggle} onClick={() => show(!open)}>
        <span>{t('未来 {0} 天可支配余额估算', [days])}</span>
        <strong>{result ? <Money value={result.available} /> : '—'}</strong>
        <ChevronDown size={19} />
      </button>
      {result?.shortfall && (
        <p className={s.warning} role="status">
          {t('{0} 预计可支配余额不足', [result.shortfall])}
        </p>
      )}
      {open && (
        <div className={s.body}>
          <Segmented
            label={t('预测天数')}
            value={days}
            onChange={setDays}
            options={['7', '30', '90'].map(value => ({ value, label: t('{0} 天', [value]) }))}
          />
          <div className={s.inputs}>
            <label>
              {t('预留资金')}
              <Input
                value={reserve}
                inputMode="decimal"
                placeholder="0.00"
                onChange={e => setReserve(e.target.value)}
              />
            </label>
            <label>
              {t('模拟额外支出')}
              <Input
                value={extra}
                inputMode="decimal"
                placeholder="0.00"
                onChange={e => setExtra(e.target.value)}
              />
            </label>
          </div>
          <label className={s.incomeCut}>
            {t('模拟周期收入减少 {0}%', [cut])}
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={cut}
              onChange={e => setCut(Number(e.target.value))}
            />
          </label>
          {!result ? (
            <p role="alert">{t('请输入最多两位小数的非负金额')}</p>
          ) : (
            <>
              <div className={s.stats}>
                <Stat label={t('活期与零钱')}>
                  <Money value={data.cash} />
                </Stat>
                <Stat label={t('预留非分期欠款')}>
                  <Money value={data.creditReserve} />
                </Stat>
                <Stat label={t('逾期分期本金')}>
                  <Money value={data.overdue} />
                </Stat>
                <Stat label={t('预计收入')}>
                  <Money value={result.income} />
                </Stat>
                <Stat label={t('计划支出与本金')}>
                  <Money value={result.outgoing} />
                </Stat>
              </div>
              <div className={s.chart} role="figure" aria-label={t('预计可支配余额走势')}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={result.points} margin={{ left: 10, right: 18, top: 14, bottom: 0 }}>
                    <XAxis
                      dataKey="date"
                      tickFormatter={v => v.slice(5)}
                      minTickGap={24}
                      tick={{ fontSize: 12, fill: 'var(--muted)' }}
                    />
                    <YAxis hide domain={['auto', 'auto']} />
                    <ReferenceLine y={0} stroke="var(--expense)" strokeDasharray="4 4" />
                    <Tooltip
                      isAnimationActive={!reduceMotion}
                      formatter={v => [formatMoney(Number(v)), t('可支配余额')]}
                      contentStyle={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
                    />
                    <Line
                      type="stepAfter"
                      dataKey="value"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      dot={false}
                      isAnimationActive={!reduceMotion}
                      animationDuration={260}
                      animationBegin={0}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <details>
                <summary>{t('计算依据')}</summary>
                <p>
                  {t(
                    '本人在用银行、现金和支付钱包扣除预留金和逾期本金。已设账单日的信用账户按还款日期计入，其他信用欠款提前预留。计入周期收支与分期本金，不含分期费用、历史待核对账单及其他日常开销。',
                  )}
                </p>
              </details>
              <PagedList items={result.upcoming} resetKey={days}>
                {event => (
                  <div className={s.event}>
                    <time>{event.date}</time>
                    <span>
                      {event.name}
                      {event.kind === 'installment'
                        ? ' · ' + t('本金')
                        : event.kind === 'credit'
                          ? ' · ' + t('信用账户还款')
                          : ''}
                    </span>
                    <Money value={event.amount} tone="signed" />
                  </div>
                )}
              </PagedList>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
