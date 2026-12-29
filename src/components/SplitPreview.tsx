'use client';
import { useState } from 'react';
import { Sheet, Button, Input, Money, IconButton, Segmented, CheckboxRow } from '@/ui';
import { X } from 'lucide-react';
import { useI18n } from './LanguageProvider';
import {
  allocation,
  transferKey,
  type ActivityPlan,
  type ShareMode,
  type ActivityPart,
} from '@/lib/settlement-preview';
import { useResource } from '@/hooks/useResource';
import { api } from '@/lib/client-api';
import { amountToCents } from '@/server/model';
import s from './SplitPreview.module.css';

export function ShareOptions({ mode, onChange }: { mode: ShareMode; onChange: (mode: ShareMode) => void }) {
  const { t } = useI18n();
  return (
    <Segmented
      label={t('分摊方式')}
      value={mode}
      onChange={onChange}
      options={[
        { value: 'equal', label: t('平均') },
        { value: 'weight', label: t('按比例') },
        { value: 'fixed', label: t('指定金额') },
      ]}
    />
  );
}
const person = (name = '', paid = 0) => ({
  name,
  paid: paid ? String(paid / 100) : '',
  weight: '1',
  fixed: '',
});
export function shareValue(text: string, mode: ShareMode) {
  if (mode === 'equal') return 1;
  if (mode === 'weight') return /^\d+$/.test(text) ? Number(text) : -1;
  if (!text) return 0;
  try {
    return amountToCents(text);
  } catch {
    return -1;
  }
}

type Props = { total: number; activity?: string; payers?: { name: string; amount: number }[] };
export function SplitPreview(props: Props) {
  const { total, activity } = props;
  const { t } = useI18n();
  const [open, show] = useState(false);
  if (total <= 0) return null;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => show(true)}>
        {t(activity ? '活动分摊与结算' : '分摊试算')}
      </Button>
      {open && (
        <Sheet open title={t(activity ? '活动分摊与结算' : '分摊试算')} onClose={() => show(false)}>
          <SplitLoader {...props} />
        </Sheet>
      )}
    </>
  );
}
function SplitLoader(props: Props) {
  const { t } = useI18n();
  const path = props.activity ? 'activities/' + props.activity + '/plan' : null;
  const plan = useResource<ActivityPlan>(path);
  if (plan.error) return <Button onClick={plan.retry}>{t('读取失败，点击重试')}</Button>;
  if (path && !plan.data) return <p role="status">{t('读取中…')}</p>;
  return <SplitEditor {...props} path={path} initial={plan.data} />;
}
function SplitEditor({
  total,
  payers,
  path,
  initial,
}: {
  total: number;
  payers?: Props['payers'];
  path: string | null;
  initial?: ActivityPlan;
}) {
  const { t } = useI18n();
  const saved = initial?.split;
  const [version, increment] = useState(initial?.version ?? 0);
  const [mode, setMode] = useState<ShareMode>(saved?.mode ?? 'equal');
  const [settled, mark] = useState(saved?.total === total ? saved.settled : []);
  const [people, set] = useState(() => {
    if (saved)
      return saved.people.map(p => ({
        ...person(p.name, p.paid),
        weight: saved.mode === 'weight' ? String(p.weight) : '1',
        fixed: saved.mode === 'fixed' ? String(p.weight / 100) : '',
      }));
    const result = payers?.filter(p => p.amount > 0).map(p => person(p.name, p.amount)) ?? [];
    while (result.length < 2) result.push(person());
    return result;
  });
  const [error, fail] = useState(''),
    [status, showStatus] = useState(''),
    [busy, lock] = useState(false);
  const [stale, setStale] = useState(saved && saved.total !== total);
  function label(i: number) {
    return people[i].name.trim() || t('成员 {0}', [i + 1]);
  }
  function change(next: typeof people) {
    set(next);
    mark([]);
    showStatus('');
    fail('');
  }
  function update(i: number, key: keyof ReturnType<typeof person>, value: string) {
    change(people.map((p, j) => (i === j ? { ...p, [key]: value } : p)));
  }
  const parts: ActivityPart[] = people.map((p, i) => ({
    name: label(i),
    paid: shareValue(p.paid, 'fixed'),
    weight: shareValue(mode === 'weight' ? p.weight : p.fixed, mode),
  }));
  const result = allocation(total, parts, mode);
  async function save() {
    if (!result || !path) return;
    lock(true);
    fail('');
    try {
      const change = await api<ActivityPlan>(path, 'PUT', {
        version,
        split: { mode, total, people: parts, settled },
      });
      increment(change.version);
      setStale(false);
      showStatus(t('已保存我的分摊记录'));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <fieldset className={s.split} disabled={busy}>
      <strong>
        {t('待分摊净支出')} <Money value={total} />
      </strong>
      <p>{t(path ? '仅本人可见。勾选已结算会记录进度，不会扣款。' : '试算不会发起转账或修改账本。')}</p>
      {stale && <p role="alert">{t('活动金额已变化，请核对垫付和分摊后保存。')}</p>}
      <ShareOptions
        mode={mode}
        onChange={m => {
          setMode(m);
          change(people);
        }}
      />
      {people.map((p, i) => (
        <div className={s.person} data-equal={mode === 'equal' || undefined} key={i}>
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
          {mode !== 'equal' && (
            <label>
              {t(mode === 'fixed' ? '应承担' : '份数')}
              <Input
                inputMode={mode === 'fixed' ? 'decimal' : 'numeric'}
                value={mode === 'fixed' ? p.fixed : p.weight}
                onChange={e => update(i, mode === 'fixed' ? 'fixed' : 'weight', e.target.value)}
              />
            </label>
          )}
          <IconButton
            label={t('移除成员 {0}', [i + 1])}
            disabled={people.length <= 2}
            onClick={() => change(people.filter((_, j) => i !== j))}
          >
            <X size={16} />
          </IconButton>
        </div>
      ))}
      <Button disabled={people.length >= 100} onClick={() => change([...people, person()])}>
        {t('添加成员')}
      </Button>
      {result ? (
        <div aria-live="polite">
          {result.shares.map((share, i) => {
            const net = parts[i].paid - share;
            return (
              <p key={i}>
                {label(i)} · {t('应承担')} <Money value={share} />{' '}
                {!!net && (
                  <>
                    {' '}
                    · {t(net > 0 ? '应收' : '应付')} <Money value={Math.abs(net)} />
                  </>
                )}
              </p>
            );
          })}
          <strong>{t('结算建议')}</strong>
          {result.transfers.length ? (
            result.transfers.map(r => {
              const key = transferKey(r),
                line = (
                  <>
                    {label(r.from)} → {label(r.to)} <Money value={r.amount} />
                  </>
                );
              return path ? (
                <CheckboxRow
                  key={key}
                  title={
                    <>
                      {t('已结算')} · {line}
                    </>
                  }
                  checked={settled.includes(key)}
                  onChange={e => {
                    mark(e.target.checked ? [...settled, key] : settled.filter(v => v !== key));
                    showStatus('');
                  }}
                />
              ) : (
                <p key={key}>{line}</p>
              );
            })
          ) : (
            <p>{t('无需结算')}</p>
          )}
        </div>
      ) : (
        <p role="status">
          {t(
            mode === 'fixed'
              ? '已付和应承担的合计都须等于净支出。'
              : '已付合计须等于待分摊净支出，份数用非负整数且不能全部为零。',
          )}
        </p>
      )}
      {error && <p role="alert">{t(error)}</p>}
      {status && <p role="status">{status}</p>}
      {path && (
        <Button variant="primary" disabled={!result} onClick={save}>
          {t('保存分摊与结算')}
        </Button>
      )}
    </fieldset>
  );
}
