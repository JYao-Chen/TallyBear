'use client';
import { useState } from 'react';
import { Button, Input, Sheet, Money } from '@/ui';
import { api } from '@/lib/client-api';
import { useResource } from '@/hooks/useResource';
import { useI18n } from '@/components/LanguageProvider';
import type { CreditStatus } from '@/lib/planning';
import s from './planning.module.css';

export function CreditSchedule({ account, onChange }: { account: string; onChange: () => void }) {
  const { t } = useI18n();
  const { data, error, retry } = useResource<CreditStatus[]>('assets/credit-cycles');
  const cycle = data?.find(r => r.accountId === account);
  const [open, show] = useState(false),
    [busy, wait] = useState(false),
    [message, fail] = useState('');
  async function save(f: FormData) {
    wait(true);
    fail('');
    try {
      await api('assets/credit-cycles', 'PUT', {
        accountId: account,
        statementDay: Number(f.get('statement')),
        paymentDay: Number(f.get('payment')),
        version: cycle?.version ?? 0,
      });
      show(false);
      retry();
      onChange();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (error)
    return (
      <Button onClick={retry}>
        {t(error)} · {t('重试')}
      </Button>
    );
  return (
    <section className={s.record}>
      <div className={s.row}>
        <strong>{t('信用账单')}</strong>
        <Button size="sm" disabled={!data} onClick={() => show(true)}>
          {t(cycle ? '修改账单周期' : '设置账单周期')}
        </Button>
      </div>
      {cycle && (
        <>
          <div className={s.row}>
            <span>
              {t('本期账单')} · {cycle.from} – {cycle.statement}
            </span>
            <Money value={Math.max(0, -cycle.closing)} />
          </div>
          <div className={s.row}>
            <span>
              {t('已出账待还')} · {cycle.due}
            </span>
            <Money value={cycle.billed} />
          </div>
          <div className={s.row}>
            <span>
              {t('未出账')} · {cycle.nextDue}
            </span>
            <Money value={cycle.unbilled} />
          </div>
          <div className={s.row}>
            <span>{t('分期剩余本金')}</span>
            <Money value={cycle.planned} />
          </div>
          <p className={s.copy}>{t('按账本记录估算，两项待还金额均不含分期本金。请以发卡机构账单为准。')}</p>
        </>
      )}
      {open && (
        <Sheet
          open
          onClose={() => {
            if (!busy) show(false);
          }}
          title={t('信用账单')}
        >
          <form
            className={s.form}
            onSubmit={event => {
              event.preventDefault();
              void save(new FormData(event.currentTarget));
            }}
          >
            <label>
              {t('每月账单日')}
              <Input
                name="statement"
                type="number"
                min={1}
                max={31}
                required
                defaultValue={cycle?.statementDay}
              />
            </label>
            <label>
              {t('每月还款日')}
              <Input
                name="payment"
                type="number"
                min={1}
                max={31}
                required
                defaultValue={cycle?.paymentDay}
              />
            </label>
            <p>{t('还款日取出账后的首个指定日期。短月按当月最后一天计算。')}</p>
            {message && <p role="alert">{t(message)}</p>}
            <Button type="submit" variant="primary" disabled={busy}>
              {t('保存账单周期')}
            </Button>
          </form>
        </Sheet>
      )}
    </section>
  );
}
