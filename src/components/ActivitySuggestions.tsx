'use client';
import { useState } from 'react';
import { Button, Field, Input, Money } from '@/ui';
import { useResource } from '@/hooks/useResource';
import { api } from '@/lib/client-api';
import type { ActivityPlan, ActivitySuggestion } from '@/lib/settlement-preview';
import { useI18n } from './LanguageProvider';
import s from './ActivitiesPage.module.css';

export function ActivitySuggestions({
  activity,
  book,
  revision,
  busy,
  onAccept,
}: {
  activity: string;
  book: string;
  revision: number;
  busy: boolean;
  onAccept: (row: ActivitySuggestion) => void;
}) {
  const { t } = useI18n();
  const path = 'activities/' + activity;
  const [input, set] = useState<string>(),
    [saving, lock] = useState(false),
    [error, fail] = useState('');
  const plan = useResource<ActivityPlan>(path + '/plan');
  const candidates = useResource<ActivitySuggestion[]>(
    book ? path + '/suggestions?book=' + book : null,
    revision + '/' + (plan.data?.version ?? 0),
  );
  async function save() {
    if (!plan.data || input === undefined) return;
    lock(true);
    fail('');
    try {
      await api(path + '/plan', 'PUT', { version: plan.data.version, rule: input });
      set(undefined);
      plan.retry();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <details className={s.suggestions}>
      <summary>
        {t('推荐加入')} {candidates.data?.length || ''}
      </summary>
      {plan.error ? (
        <Button onClick={plan.retry}>{t('读取失败，点击重试')}</Button>
      ) : (
        plan.data && (
          <div className={s.rule}>
            <Field label={t('商家名称包含')}>
              {control => (
                <Input
                  {...control}
                  maxLength={100}
                  value={input ?? plan.data!.rule}
                  onChange={e => set(e.target.value)}
                />
              )}
            </Field>
            <Button disabled={saving || input === undefined || input === plan.data.rule} onClick={save}>
              {t(input === '' ? '清除规则' : '保存规则')}
            </Button>
          </div>
        )
      )}
      {error && <p role="alert">{t(error)}</p>}
      {candidates.error ? (
        <Button onClick={candidates.retry}>{t('读取失败，点击重试')}</Button>
      ) : candidates.pending ? (
        <p role="status">{t('读取中…')}</p>
      ) : candidates.data?.length ? (
        candidates.data.map(row => (
          <div key={row.id} className={s.activityAddRow}>
            <div>
              <strong>{row.title || row.payee || row.category}</strong> <Money value={row.amount} />
              <small>
                {row.date} · {row.payee} ·{' '}
                {t(row.rule ? '商家规则' : row.similar ? '活动中出现过的商家' : '活动期间')}
              </small>
            </div>
            <Button disabled={busy} onClick={() => onAccept(row)}>
              {t('加入')}
            </Button>
          </div>
        ))
      ) : (
        <p>{t('没有匹配结果')}</p>
      )}
    </details>
  );
}
