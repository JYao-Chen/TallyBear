'use client';
import type { ReactNode } from 'react';
import { Button, Input } from '@/ui';
import { currencySymbol } from '@/lib/deployment';
import { AmountPad } from './AmountPad';
import { useI18n } from './LanguageProvider';
import styles from './QuickEntry.module.css';
type Props = {
  kind: string;
  badge: ReactNode;
  review: boolean;
  canSimplify: boolean;
  simple: boolean;
  setSimple: (v: boolean) => void;
  busy: boolean;
  amount: string;
  canSubmit: boolean;
  disabled: boolean;
  onChange: (v: string) => void;
};
export function EntryAmount({
  kind,
  badge,
  review,
  canSimplify,
  simple,
  setSimple,
  busy,
  amount,
  canSubmit,
  disabled,
  onChange,
}: Props) {
  const { t: tr } = useI18n();
  return (
    <div className={styles.amount}>
      {kind === 'refund'
        ? tr('实际退回多少钱？')
        : kind === 'income'
          ? tr('收到多少钱？')
          : tr('这一笔多少钱？')}
      {badge}
      {canSimplify && (
        <Button
          variant="ghost"
          size="sm"
          className={styles.mode}
          aria-pressed={simple}
          onClick={() => setSimple(!simple)}
        >
          {tr(simple ? '完整填写' : '精简记账')}
        </Button>
      )}
      <div>
        <span>{currencySymbol()}</span>
        <Input
          aria-label={tr('金额（元）')}
          inputMode="decimal"
          placeholder={review ? tr('请补充金额') : '0.00'}
          value={amount}
          required
          disabled={busy}
          onChange={e => {
            onChange(e.target.value);
          }}
          autoComplete="off"
        />
        <AmountPad
          value={amount}
          canSubmit={canSubmit}
          disabled={disabled}
          onApply={v => {
            onChange(v);
          }}
        />
      </div>
    </div>
  );
}
