'use client';
import { useState } from 'react';
import { Plus, Flag } from 'lucide-react';
import { Button, Card, Money, Sheet, Input, ConfirmDialog } from '@/ui';
import { useResource } from '@/hooks/useResource';
import { useI18n } from '@/components/LanguageProvider';
import { DateField } from '@/components/DateField';
import { PagedList } from '@/components/PagedList';
import { newId } from '@/lib/client-id';
import { api } from '@/lib/client-api';
import { recordingDate } from '@/lib/entry-time';
import { advancePeriod } from '@/lib/period';
import type { Goal } from '@/lib/planning';
import { amountToCents } from '@/server/model';
import s from './planning.module.css';

export function SavingGoals({ family, revision }: { family?: string; revision: unknown }) {
  const { t } = useI18n();
  const { data, error, retry } = useResource<Goal[]>(
    'saving-targets' + (family ? '?family=' + family : ''),
    revision,
  );
  const [focus, change] = useState<Goal | null>(null),
    [mode, show] = useState<'save' | 'progress' | 'archive' | null>(null);
  const [busy, wait] = useState(false),
    [message, fail] = useState(''),
    [archived, include] = useState(false);
  function open(value: Goal | null, next: typeof mode) {
    change(value);
    fail('');
    show(next);
  }
  async function submit(values: Record<string, unknown>) {
    fail('');
    wait(true);
    try {
      await api('saving-targets', 'POST', {
        ...values,
        op: mode,
        id: focus?.id ?? newId(),
        version: focus?.version ?? 0,
        familyId: family || null,
      });
      retry();
      show(null);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const editor = mode === 'save' || mode === 'progress';
  return (
    <Card
      title={t(family ? '共同储蓄目标' : '储蓄目标')}
      action={
        <Button size="sm" onClick={() => open(null, 'save')}>
          <Plus size={15} />
          {t('新建目标')}
        </Button>
      }
    >
      {error ? (
        <Button onClick={retry}>
          {t(error)} · {t('重试')}
        </Button>
      ) : !data ? (
        <p role="status">{t('读取中…')}</p>
      ) : (
        <>
          {!data.length && <p className={s.copy}>{t('填写目标金额和期限，再记录已经预留的资金。')}</p>}
          <PagedList items={data.filter(row => archived || !row.archived)} resetKey={String(archived)}>
            {row => {
              const remaining = Math.max(0, row.target - row.total);
              const days = Math.max(
                1,
                Math.floor((Date.parse(row.due) - Date.parse(recordingDate())) / 86400000) + 1,
              );
              return (
                <article className={s.record}>
                  <div className={s.row}>
                    <strong>
                      <Flag size={16} /> {row.title}
                    </strong>
                    <time>{row.due}</time>
                  </div>
                  <progress value={Math.min(row.total, row.target)} max={row.target} aria-label={row.title} />
                  <div className={s.row}>
                    <span>
                      <Money value={row.total} /> / <Money value={row.target} />
                    </span>
                    {row.archived ? (
                      t('已归档')
                    ) : remaining === 0 ? (
                      t('已达成')
                    ) : row.due < recordingDate() ? (
                      t('已到期')
                    ) : (
                      <span>
                        {t('每天需预留')} <Money value={Math.ceil(remaining / days)} />
                      </span>
                    )}
                  </div>
                  {family &&
                    row.members.map(m => (
                      <div key={m.id} className={s.row}>
                        <span>{m.name}</span>
                        <Money value={m.amount} />
                      </div>
                    ))}
                  <div className={s.buttons}>
                    {!row.archived && (
                      <Button size="sm" onClick={() => open(row, 'progress')}>
                        {t('更新我的进度')}
                      </Button>
                    )}
                    {row.editable && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => open(row, 'save')}>
                          {t('编辑')}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => open(row, 'archive')}>
                          {t(row.archived ? '恢复目标' : '归档目标')}
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            }}
          </PagedList>
          {data.some(r => r.archived) && (
            <Button variant="ghost" onClick={() => include(!archived)}>
              {t(archived ? '隐藏已归档' : '查看已归档')}
            </Button>
          )}
        </>
      )}
      {editor && (
        <Sheet
          open
          title={t(mode === 'progress' ? '更新我的进度' : focus ? '编辑目标' : '新建目标')}
          onClose={() => {
            if (!busy) show(null);
          }}
        >
          <form
            className={s.form}
            onSubmit={event => {
              event.preventDefault();
              const f = new FormData(event.currentTarget);
              try {
                const amount = amountToCents(String(f.get('amount')));
                if (mode === 'save' && !amount) throw Error(t('请输入大于0的金额'));
                void submit(
                  mode === 'progress'
                    ? { amount }
                    : { title: f.get('title'), due: f.get('due'), target: amount },
                );
              } catch (e) {
                fail((e as Error).message);
              }
            }}
          >
            {mode === 'save' ? (
              <>
                <label>
                  {t('目标名称')}
                  <Input required name="title" maxLength={100} defaultValue={focus?.title} />
                </label>
                <label>
                  {t('目标金额')}
                  <Input
                    required
                    name="amount"
                    inputMode="decimal"
                    defaultValue={focus ? String(focus.target / 100) : ''}
                  />
                </label>
                <label>
                  {t('目标日期')}
                  <DateField
                    name="due"
                    required
                    type="date"
                    defaultValue={focus?.due ?? advancePeriod(recordingDate(), 'year', 1)}
                  />
                </label>
              </>
            ) : (
              <>
                <strong>{focus?.title}</strong>
                <label>
                  {t('本人累计预留金额')}
                  <Input required name="amount" inputMode="decimal" defaultValue={(focus?.mine ?? 0) / 100} />
                </label>
                <p>{t('仅更新进度，不会扣款或转账。')}</p>
              </>
            )}
            {message && <p role="alert">{t(message)}</p>}
            <Button variant="primary" type="submit" disabled={busy}>
              {t('保存')}
            </Button>
          </form>
        </Sheet>
      )}
      {mode === 'archive' && focus && (
        <ConfirmDialog
          open
          title={t(focus.archived ? '恢复目标' : '归档目标')}
          danger={false}
          busy={busy}
          onCancel={() => show(null)}
          onConfirm={() => submit({ archived: !focus.archived })}
        >
          {focus.title}
          {message && <p role="alert">{t(message)}</p>}
        </ConfirmDialog>
      )}
    </Card>
  );
}
