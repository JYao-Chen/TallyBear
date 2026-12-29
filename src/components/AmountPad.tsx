'use client';
import { Calculator, Delete } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton, Sheet, Money } from '@/ui';
import { useI18n } from './LanguageProvider';
import { calculateAmount } from '@/lib/amount-calculator';
import s from './QuickEntry.module.css';

export function AmountPad({
  value,
  disabled,
  onApply,
  canSubmit = false,
}: {
  value: string;
  disabled: boolean;
  onApply: (value: string) => void;
  canSubmit?: boolean;
}) {
  const { t } = useI18n();
  const [expression, set] = useState<string | null>(null);
  const result = expression ? calculateAmount(expression) : null;
  function press(key: string) {
    const raw = expression ?? '';
    if (key === 'C') return set('');
    if (key === '⌫') return set(raw.slice(0, -1));
    if (raw.length >= 96) return;
    const last = raw.split(/[+−×÷]/).at(-1) ?? '';
    if (key === '.') {
      if (!last.includes('.')) set(raw + (last ? '.' : '0.'));
    } else if (/[+−×÷]/.test(key)) {
      if (raw && !raw.endsWith('.')) set(raw.replace(/[+−×÷]$/, '') + key);
    } else if (!/\.\d{2}$/.test(last)) set(raw + key);
  }
  return (
    <>
      <IconButton disabled={disabled} label={t('金额计算器')} onClick={() => set(value)}>
        <Calculator size={19} />
      </IconButton>
      <Sheet open={expression !== null} onClose={() => set(null)} title={t('金额计算器')}>
        <div className={s.pad}>
          <output aria-live="polite">
            {expression || '0'}
            <strong>{result === null ? '—' : <Money value={result} />}</strong>
          </output>
          {['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', '⌫', '+'].map(key => (
            <Button key={key} aria-label={key === '⌫' ? t('退格') : key} onClick={() => press(key)}>
              {key === '⌫' ? <Delete size={19} /> : key}
            </Button>
          ))}
          <Button onClick={() => press('C')}>{t('清空')}</Button>
          <Button
            className={s.apply}
            variant={canSubmit ? 'secondary' : 'primary'}
            disabled={result === null || disabled}
            onClick={() => {
              if (result !== null) {
                onApply((result / 100).toFixed(2));
                set(null);
              }
            }}
          >
            {t('使用计算结果')}
          </Button>
          {canSubmit && (
            <Button
              className={s.saveAmount}
              variant="primary"
              disabled={result === null || disabled}
              onClick={e => {
                if (result === null) return;
                const form = e.currentTarget.form;
                onApply((result / 100).toFixed(2));
                set(null);
                requestAnimationFrame(() => {
                  if (form?.isConnected) form.requestSubmit();
                });
              }}
            >
              {t('使用结果并保存这笔账')}
            </Button>
          )}
        </div>
      </Sheet>
    </>
  );
}
