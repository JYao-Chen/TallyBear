'use client';
import styles from './ChatActionEditor.module.css';
import { useMask } from './ThemeProvider';
import { TextArea, Input, Button } from '@/ui';
import { EntryInstallmentFields } from './EntryInstallmentFields';
import { normalizeTransactionTime } from '@/lib/entry-time';
import { FamilyActionEditor } from './FamilyActionEditor';
import { useEffect, useState } from 'react';
import type { ChatAction } from '@/lib/chat-actions';
import { VisualSelect } from './VisualSelect';
import { LineItemsEditor } from './LineItems';
import { lineItemsSchema } from '@/lib/line-items';
import { SceneFields } from './SceneFields';
import { useI18n } from './LanguageProvider';
import { amountToCents } from '@/server/model';
function StandardActionEditor({
  action,
  onSave,
  onCancel,
}: {
  action: ChatAction;
  onSave: (data: Record<string, any>) => Promise<void>;
  onCancel: () => void;
}) {
  const mask = useMask();
  const { t } = useI18n(),
    [data, setData] = useState<Record<string, any>>({ ...action.data, targetBook: action.bookId }),
    [options, setOptions] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const update = (key: string, value: any) => setData(d => ({ ...d, [key]: value }));
  useEffect(() => {
    const c = new AbortController();
    fetch(`/api/books/${data.targetBook}/chat?options=${data.targetBook}`, { signal: c.signal })
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        return d;
      })
      .then(setOptions)
      .catch(e => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [data.targetBook]);
  const fields: Record<string, string> = {
    allocationStart: '费用分摊起始月份',
    allocationMonths: '费用分摊月数',
    content: '记忆描述',
    title: '账目标题',
    name: '名称',
    date: '交易日期',
    occurredAt: '交易时间',
    note: '备注',
    payee: '商家',
    nextDate: '首次扣款日期',
    intervalCount: '间隔数量',
    month: '预算月份',
    startDate: '分摊开始日期',
    periodCount: '覆盖数量',
    firstDate: '首次还款日期',
    terms: '分期期数',
    principal: '本次还款本金',
    fee: '本次手续费',
    fees: '总手续费',
    amount: '金额',
  };
  const baseKeys = (
    {
      management: [],
      memory: ['title', 'content'],
      entry: ['title', 'amount', 'date', 'occurredAt', 'payee', 'note'],
      transaction: ['title', 'amount', 'date', 'occurredAt', 'payee', 'note'],
      template: ['name', 'title', 'amount', 'note'],
      schedule: ['name', 'amount', 'nextDate', 'intervalCount', 'note'],
      budget: ['amount', 'month'],
      allocation: ['startDate', 'periodCount'],
      installment: ['name', 'amount', 'date', 'terms', 'firstDate', 'fees'],
      repayment: ['date', 'principal', 'fee'],
    } as const
  )[action.kind as Exclude<ChatAction['kind'], 'family'>];
  const keys: readonly string[] =
    action.kind === 'installment' && data.allocate
      ? [...baseKeys, 'allocationStart', 'allocationMonths']
      : baseKeys;
  return (
    <form
      className={styles.chatInlineEditor}
      aria-label={t('更新卡片')}
      onSubmit={async e => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
          const patch = { ...data };
          const form = new FormData(e.currentTarget);
          for (const key of keys) {
            const v = String(form.get(key) ?? '');
            patch[key] = ['amount', 'principal', 'fee', 'fees'].includes(key)
              ? v
                ? amountToCents(v)
                : undefined
              : ['intervalCount', 'periodCount', 'terms', 'allocationMonths'].includes(key)
                ? v
                  ? Number(v)
                  : undefined
                : key === 'allocationStart' && v
                  ? v + '-01'
                  : v;
          }
          for (const key of Object.keys(patch)) if (key.endsWith('Input')) delete patch[key];
          await onSave(patch);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {options && ['entry', 'template', 'schedule', 'budget'].includes(action.kind) && (
        <label>
          {t('记入账本')}
          <VisualSelect
            label={t('记入账本')}
            value={data.targetBook}
            onChange={v => {
              update('targetBook', v);
            }}
            options={options.books.map((b: any) => ({ value: b.id, label: b.name, icon: b.icon }))}
          />
        </label>
      )}
      {options && (
        <div className={styles.formGrid}>
          {!['memory', 'budget', 'allocation'].includes(action.kind) && (
            <label>
              {t('资金钱包')}
              <VisualSelect
                label={t('资金钱包')}
                value={data.accountId || ''}
                onChange={v => update('accountId', v)}
                options={[
                  { value: '', label: t('请选择') },
                  ...options.accounts.map((a: any) => ({
                    value: a.id,
                    label: [a.name, mask(a.suffix)].filter(Boolean).join(' · '),
                    account: true,
                    accountName: [a.institution, a.name].join(' '),
                  })),
                ]}
              />
            </label>
          )}
          {!['memory', 'allocation', 'repayment'].includes(action.kind) && (
            <label>
              {t('分类')}
              <VisualSelect
                label={t('分类')}
                value={data.category || ''}
                onChange={v => setData(d => ({ ...d, category: v, categorySource: 'explicit' }))}
                options={[
                  { value: '', label: t('请选择') },
                  ...options.categories.map((c: any) => ({ value: c.name, label: c.name, icon: c.icon })),
                ]}
              />
            </label>
          )}
        </div>
      )}
      {options && ['entry', 'transaction'].includes(action.kind) && (
        <label>
          {t('所属活动（选填）')}
          <VisualSelect
            label={t('所属活动')}
            value={data.activityId || ''}
            onChange={v => update('activityId', v || null)}
            options={[
              { value: '', label: t('不归入活动') },
              ...options.activities
                .filter((a: any) => !a.archived || a.id === data.activityId)
                .map((a: any) => ({
                  value: a.id,
                  label:
                    (a.familyName ? `${a.familyName} · ` : '') +
                    a.name +
                    (a.archived ? ` · ${t('已归档')}` : ''),
                })),
            ]}
          />
        </label>
      )}
      {['entry', 'transaction', 'template', 'schedule'].includes(action.kind) && (
        <details className={styles.entryOptional}>
          <summary>{t('消费场景')}</summary>
          <SceneFields
            value={data.scene}
            onChange={(scene, title) => setData(d => ({ ...d, scene, ...(title ? { title } : {}) }))}
          />
        </details>
      )}
      {action.kind === 'installment' && (
        <>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={!!data.allocate}
              onChange={e => update('allocate', e.target.checked)}
            />
            {t('本金费用分摊')}
          </label>
          <p className={styles.muted}>
            {t(
              '还款日期和期数只决定还款排期。费用分摊另设使用月份与月数，按自然月等额归属；只建立还款计划可关闭。',
            )}
          </p>
        </>
      )}
      <div className={styles.formGrid}>
        {keys.map(key => (
          <label className={key === 'note' ? styles.receiptFactWide : undefined} key={key}>
            {t(fields[key])}
            {key === 'note' ? (
              <TextArea
                name={key}
                rows={3}
                value={data[key] ?? ''}
                onChange={e => update(key, e.target.value)}
              />
            ) : (
              <Input
                name={key}
                type={
                  key === 'occurredAt'
                    ? 'time'
                    : ['date', 'nextDate', 'startDate', 'firstDate'].includes(key)
                      ? 'date'
                      : ['month', 'allocationStart'].includes(key)
                        ? 'month'
                        : key === 'allocationMonths'
                          ? 'number'
                          : 'text'
                }
                step={key === 'occurredAt' || key === 'allocationMonths' ? 1 : undefined}
                min={key === 'allocationMonths' ? 1 : undefined}
                max={key === 'allocationMonths' ? 1200 : undefined}
                required={key === 'allocationStart' || key === 'allocationMonths'}
                value={
                  key === 'allocationStart'
                    ? (data[key] || '').slice(0, 7)
                    : key === 'occurredAt'
                      ? normalizeTransactionTime(data[key])
                      : ['amount', 'principal', 'fee', 'fees'].includes(key)
                        ? (data[key + 'Input'] ?? (data[key] == null ? '' : String(data[key] / 100)))
                        : (data[key] ?? '')
                }
                onChange={e =>
                  key === 'allocationStart'
                    ? update(key, e.target.value ? e.target.value + '-01' : '')
                    : update(
                        ['amount', 'principal', 'fee', 'fees'].includes(key) ? key + 'Input' : key,
                        e.target.value,
                      )
                }
                inputMode={['amount', 'principal', 'fee', 'fees'].includes(key) ? 'decimal' : undefined}
              />
            )}
          </label>
        ))}
      </div>
      {['entry', 'transaction'].includes(action.kind) && data.kind === 'expense' && (
        <EntryInstallmentFields
          value={data.installment}
          onChange={v => update('installment', v)}
          credit={options?.accounts.some((a: any) => a.id === data.accountId && a.type === 'credit') || false}
        />
      )}
      {['entry', 'transaction', 'template', 'schedule'].includes(action.kind) && (
        <LineItemsEditor
          category={data.category}
          categories={options?.categories}
          items={
            lineItemsSchema.safeParse(data.lineItems).success
              ? lineItemsSchema.parse(data.lineItems)
              : data.lineItems || []
          }
          total={data.amountInput !== undefined ? Number(data.amountInput) * 100 : data.amount || 0}
          onChange={items => update('lineItems', items)}
          onTotal={amount => setData(d => ({ ...d, amount, amountInput: String(amount / 100) }))}
        />
      )}{' '}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.inline}>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || !options || options.bookId !== data.targetBook}
        >
          {t('更新卡片')}
        </Button>
        <Button type="button" disabled={busy} onClick={onCancel}>
          {t('取消修改')}
        </Button>
      </div>
    </form>
  );
}

export function ChatActionEditor(props: Parameters<typeof StandardActionEditor>[0]) {
  return props.action.kind === 'family' ? (
    <FamilyActionEditor {...props} />
  ) : (
    <StandardActionEditor {...props} />
  );
}
