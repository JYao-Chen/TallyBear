'use client';
import { useState } from 'react';
import { Button, Card, CheckboxRow, ConfirmDialog, Input, Money, Select, Sheet } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import { DateField } from '@/components/DateField';
import { PagedList } from '@/components/PagedList';
import { useResource } from '@/hooks/useResource';
import { api } from '@/lib/client-api';
import { newId } from '@/lib/client-id';
import { monthRange } from '@/lib/ledger-types';
import { recordingDate } from '@/lib/entry-time';
import { amountToCents } from '@/server/model';
import { periodNames, type PeriodPlan, type BudgetStatus } from '@/lib/planning';
import s from './planning.module.css';

export function PeriodPlans({
  book,
  month,
  categories,
  canWrite,
  revision,
}: {
  book: string;
  month: string;
  categories: string[];
  canWrite: boolean;
  revision: number;
}) {
  const { t } = useI18n();
  const now = recordingDate();
  const at = now.startsWith(month) ? now : monthRange(month).to;
  const path = 'books/' + book + '/period-budgets';
  const { data, error, retry } = useResource<BudgetStatus[]>(path + '?at=' + at, revision);
  const [edit, change] = useState<PeriodPlan | null>(null),
    [removing, remove] = useState(false);
  const [problem, fail] = useState(''),
    [busy, wait] = useState(false);
  async function update(method: string, body: object) {
    wait(true);
    fail('');
    try {
      await api(path, method, body);
      change(null);
      remove(false);
      retry();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const warning = problem && (
    <p role="alert" className={s.warning}>
      {t(problem)}
    </p>
  );
  return (
    <div className={s.section}>
      <Card
        title={t('独立周期预算')}
        action={
          canWrite && (
            <Button
              onClick={() => {
                fail('');
                change({
                  id: newId(),
                  name: '',
                  category: '',
                  amount: 0,
                  day: 1,
                  kind: 'payday',
                  carry: false,
                  start: month + '-01',
                  end: null,
                  version: 0,
                });
              }}
            >
              {t('新建周期预算')}
            </Button>
          )
        }
      >
        {error ? (
          <Button onClick={retry}>
            {t(error)} · {t('重试')}
          </Button>
        ) : !data ? (
          <p>{t('读取中…')}</p>
        ) : !data.length ? (
          <p className={s.copy}>{t('设定独立的发薪、年度或自选区间预算，额度不叠加到月预算。')}</p>
        ) : (
          <div className={s.grid}>
            {data.map(plan => {
              const current = plan.periods.at(-1)!;
              return (
                <article className={s.record} key={plan.id}>
                  <div className={s.row}>
                    <strong>{plan.name}</strong>
                    <span>
                      {plan.category || t('全部分类')} · {t(periodNames[plan.kind])}
                    </span>
                  </div>
                  <div className={s.row}>
                    <time>
                      {current.from} – {current.to}
                    </time>
                    {canWrite && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          fail('');
                          change(plan);
                        }}
                      >
                        {t('修改预算')}
                      </Button>
                    )}
                  </div>
                  {plan.unresolved && <p role="alert">{t('部分分摊需要重新核对')}</p>}
                  <progress
                    aria-label={plan.name}
                    value={Math.max(0, Math.min(current.spent, current.target))}
                    max={current.target}
                    style={{ accentColor: current.remaining < 0 ? 'var(--expense)' : 'var(--accent)' }}
                  />
                  <div className={s.row}>
                    <span>{t('预算剩余')}</span>
                    <Money size="large" value={current.remaining} />
                  </div>
                  <div className={s.row}>
                    <span>
                      {t('净支出')} <Money value={current.spent} />
                    </span>
                    <span>
                      {t('上期结转')} <Money value={current.carry} />
                    </span>
                  </div>
                  {current.spent > current.target * 0.8 && (
                    <p className={s.warning}>
                      {t(current.remaining < 0 ? '已超过总预算' : '已使用超过八成预算')}
                    </p>
                  )}
                  {plan.periods.length > 1 && (
                    <details>
                      <summary>{t('结转明细')}</summary>
                      <PagedList items={plan.periods.slice(0, -1).reverse()}>
                        {p => (
                          <div className={s.row}>
                            <span>
                              {p.from} – {p.to}
                            </span>
                            <Money value={Math.max(0, p.remaining)} />
                          </div>
                        )}
                      </PagedList>
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {edit && (
          <Sheet
            open
            title={t(edit.version ? '修改预算' : '新建周期预算')}
            onClose={() => {
              if (!busy) change(null);
            }}
          >
            <form
              className={s.form}
              onSubmit={e => {
                e.preventDefault();
                try {
                  const amount = amountToCents(String(new FormData(e.currentTarget).get('amount')));
                  if (!amount) throw Error('请输入大于0的金额');
                  if (edit.end && edit.end < edit.start) throw Error('结束日期不能早于开始日期');
                  void update('PUT', { ...edit, amount });
                } catch (e) {
                  fail((e as Error).message);
                }
              }}
            >
              <label>
                {t('预算名称')}
                <Input
                  value={edit.name}
                  required
                  maxLength={80}
                  onChange={e => change({ ...edit, name: e.target.value })}
                />
              </label>
              <label>
                {t('预算周期')}
                <Select
                  value={edit.kind}
                  onChange={e => {
                    const kind = e.target.value as PeriodPlan['kind'];
                    change({
                      ...edit,
                      kind,
                      carry: kind !== 'custom' && edit.carry,
                      end: kind === 'custom' ? monthRange(edit.start.slice(0, 7)).to : null,
                    });
                  }}
                >
                  {Object.entries(periodNames).map(([key, label]) => (
                    <option key={key} value={key}>
                      {t(label)}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                {t('开始日期')}
                <DateField
                  key={edit.kind}
                  type={edit.kind === 'custom' ? 'date' : 'month'}
                  required
                  value={edit.kind === 'custom' ? edit.start : edit.start.slice(0, 7)}
                  onChange={v => change({ ...edit, start: v.length === 7 ? v + '-01' : v })}
                />
              </label>
              {edit.kind === 'custom' && (
                <label>
                  {t('结束日期')}
                  <DateField
                    required
                    type="date"
                    value={edit.end || ''}
                    onChange={end => change({ ...edit, end })}
                  />
                </label>
              )}
              {edit.kind === 'payday' && (
                <label>
                  {t('每月发薪日')}
                  <Input
                    type="number"
                    required
                    min={1}
                    max={31}
                    value={edit.day || ''}
                    onChange={e => change({ ...edit, day: Number(e.target.value) })}
                  />
                </label>
              )}
              <label>
                {t('分类')}
                <Select value={edit.category} onChange={e => change({ ...edit, category: e.target.value })}>
                  <option value="">{t('全部分类')}</option>
                  {[...new Set([...categories, edit.category].filter(Boolean))].map(c => (
                    <option value={c} key={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                {t('每期预算')}
                <Input
                  name="amount"
                  inputMode="decimal"
                  required
                  defaultValue={edit.amount ? edit.amount / 100 : ''}
                />
              </label>
              {edit.kind !== 'custom' && (
                <CheckboxRow
                  title={t('剩余额度结转到下期')}
                  checked={edit.carry}
                  onChange={e => change({ ...edit, carry: e.target.checked })}
                />
              )}
              {warning}
              <div className={s.buttons}>
                {edit.version > 0 && (
                  <Button variant="danger" onClick={() => remove(true)}>
                    {t('删除预算')}
                  </Button>
                )}
                <Button type="submit" variant="primary" disabled={busy}>
                  {t('保存预算')}
                </Button>
              </div>
            </form>
            {removing && (
              <ConfirmDialog
                open
                title={t('删除预算')}
                busy={busy}
                onCancel={() => remove(false)}
                onConfirm={() => update('DELETE', { id: edit.id, version: edit.version })}
              >
                {t('仅删除预算规则，保留账目。')}
                {warning}
              </ConfirmDialog>
            )}
          </Sheet>
        )}
      </Card>
    </div>
  );
}
