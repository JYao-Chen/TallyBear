'use client';
import { useState } from 'react';
import { Sheet, Button, Input, Money, IconButton } from '@/ui';
import { X } from 'lucide-react';
import { useI18n } from './LanguageProvider';
import { splitExpense } from '@/lib/settlement-preview';
import { amountToCents } from '@/server/model';
import s from './SplitPreview.module.css';

const person = () => ({ name: '', paid: '', weight: '1' });
export function SplitPreview({ total }: { total: number }) {
  const { t } = useI18n();
  const [open, show] = useState(false),
    [people, set] = useState([person(), person()]);
  if (total <= 0) return null;
  function label(i: number) {
    return people[i].name.trim() || t('成员 {0}', [i + 1]);
  }
  function update(i: number, key: keyof ReturnType<typeof person>, value: string) {
    set(old => old.map((p, j) => (j === i ? { ...p, [key]: value } : p)));
  }
  const result = splitExpense(
    total,
    people.map(p => {
      let paid = 0;
      try {
        paid = p.paid ? amountToCents(p.paid) : 0;
      } catch {
        paid = -1;
      }
      return { paid, weight: /^\d+$/.test(p.weight) ? Number(p.weight) : -1 };
    }),
  );
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          set([person(), person()]);
          show(true);
        }}
      >
        {t('分摊试算')}
      </Button>
      {open && (
        <Sheet open title={t('分摊试算')} onClose={() => show(false)}>
          <div className={s.split}>
            <strong>
              {t('待分摊净支出')} <Money value={total} />
            </strong>
            <p>{t('填入每人的已付金额，未付留空。份数相同即均摊。试算不会发起转账或修改账本。')}</p>
            {people.map((p, i) => (
              <div className={s.person} key={i}>
                <label>
                  {t('成员 {0}', [i + 1])}
                  <Input value={p.name} maxLength={40} onChange={e => update(i, 'name', e.target.value)} />
                </label>
                <label>
                  {t('已付')}
                  <Input
                    value={p.paid}
                    inputMode="decimal"
                    placeholder="0.00"
                    onChange={e => update(i, 'paid', e.target.value)}
                  />
                </label>
                <label>
                  {t('份数')}
                  <Input
                    inputMode="numeric"
                    value={p.weight}
                    onChange={e => update(i, 'weight', e.target.value)}
                  />
                </label>
                <IconButton
                  label={t('移除成员 {0}', [i + 1])}
                  disabled={people.length <= 2}
                  onClick={() => set(old => old.filter((_, j) => i !== j))}
                >
                  <X size={16} />
                </IconButton>
              </div>
            ))}
            <Button onClick={() => set(old => [...old, person()])}>{t('添加成员')}</Button>
            {result ? (
              <div aria-live="polite">
                {result.shares.map((share, i) => (
                  <p key={i}>
                    {label(i)} · {t('应承担')} <Money value={share} />
                  </p>
                ))}
                <strong>{t('结算建议')}</strong>
                {result.transfers.length ? (
                  result.transfers.map(r => (
                    <p key={r.from + '-' + r.to}>
                      {label(r.from)} → {label(r.to)} <Money value={r.amount} />
                    </p>
                  ))
                ) : (
                  <p>{t('无需结算')}</p>
                )}
              </div>
            ) : (
              <p role="status">{t('已付合计须等于待分摊净支出，份数用非负整数且不能全部为零。')}</p>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
