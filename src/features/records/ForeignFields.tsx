'use client';
import { useI18n } from '@/components/LanguageProvider';
import { Button, Input, Money, Select } from '@/ui';
import { convertForeign, type ForeignAmount } from '@/lib/entry-records';
import s from './records.module.css';

const currencies = Intl.supportedValuesOf('currency');
export function ForeignFields({
  value,
  change,
  apply,
}: {
  value: ForeignAmount | null;
  change: (v: ForeignAmount | null) => void;
  apply?: (cents: number) => void;
}) {
  const { currency, t } = useI18n();
  const amount = value ? convertForeign(value) : null;
  if (!value)
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => change({ currency: currency === 'USD' ? 'EUR' : 'USD', amount: '', rate: '' })}
      >
        {t('添加原币金额')}
      </Button>
    );
  return (
    <div className={s.fx}>
      <label>
        {t('原币')}
        <Select
          value={value.currency}
          onChange={e => change({ ...value, currency: e.target.value, rate: '' })}
        >
          {currencies
            .filter(c => c !== currency)
            .map(c => (
              <option value={c} key={c}>
                {c}
              </option>
            ))}
        </Select>
      </label>
      <label>
        {t('原币金额')}
        <Input
          inputMode="decimal"
          value={value.amount}
          onChange={e => change({ ...value, amount: e.target.value })}
        />
      </label>
      <label>
        {t('汇率')} · {currency}/{value.currency}
        <Input
          inputMode="decimal"
          value={value.rate}
          onChange={e => change({ ...value, rate: e.target.value })}
        />
      </label>
      <div className={s.row}>
        {apply ? (
          <Button
            disabled={amount === null}
            onClick={() => {
              if (amount !== null) apply(amount);
            }}
          >
            {t('填入折算金额')}
            {amount !== null && <Money value={amount} />}
          </Button>
        ) : (
          amount !== null && (
            <strong>
              {t('折算金额')} <Money value={amount} />
            </strong>
          )
        )}
        <Button variant="ghost" size="sm" onClick={() => change(null)}>
          {t('移除原币金额')}
        </Button>
      </div>
    </div>
  );
}
