'use client';
import { useState } from 'react';
import { Save, SlidersHorizontal } from 'lucide-react';
import { Button, CheckboxRow, Field, Input, Sheet } from '@/ui';
import { amountToCents } from '@/server/model';
import { useI18n } from '@/components/LanguageProvider';
import { viewSchema } from '@/lib/analysis-panels';
import { useExplorer, panelTitles } from './explorer';
import s from '@/components/AnalysisExplorer.module.css';

export function AnalysisTools() {
  const { t } = useI18n();
  const [open, toggle] = useState(false);
  const { available, panels, view, update, save, source, persist, message, resource, streaming } =
    useExplorer();
  return (
    <>
      <div className={s.row}>
        <Button variant="ghost" size="sm" onClick={() => toggle(true)}>
          <SlidersHorizontal size={15} />
          {t('组合视图')}
        </Button>
        {source && !streaming && (
          <Button
            size="sm"
            disabled={persist === 'saving' || resource.pending || !!resource.error}
            onClick={save}
          >
            <Save size={14} />
            {t(persist === 'saved' ? '已保存' : '保存当前视图')}
          </Button>
        )}
      </div>
      {message && <p role="alert">{t(message)}</p>}
      {resource.error && (
        <div role="alert" className={s.row}>
          {t(resource.error)}
          <Button size="sm" onClick={resource.retry}>
            {t('重试')}
          </Button>
        </div>
      )}
      {resource.pending && <p role="status">{t('读取中…')}</p>}
      {open && (
        <Sheet
          title={t('组合视图')}
          open
          onClose={() => toggle(false)}
          footer={
            <Button variant="primary" onClick={() => toggle(false)}>
              {t('完成')}
            </Button>
          }
        >
          <div className={s.switches}>
            {available.map(p => (
              <CheckboxRow
                key={p}
                title={t(panelTitles[p])}
                checked={panels.includes(p)}
                onChange={e =>
                  update({ panels: e.target.checked ? [...panels, p] : panels.filter(x => x !== p) })
                }
              />
            ))}
          </div>
        </Sheet>
      )}
      {view.range && !panels.includes('filters') && (
        <Button size="sm" onClick={() => update({ range: undefined })}>
          {t('恢复原始图表')}
        </Button>
      )}
    </>
  );
}

export function ParametersView() {
  const { t } = useI18n();
  const { base, view, update, original } = useExplorer();
  const [error, fail] = useState('');
  if (!base) return null;
  const initial = view.range ?? {
    ...base,
    categories: [...new Set([base.category, ...base.categories].filter(Boolean))],
  };
  const money = (v?: number) => (v === undefined ? '' : String(v / 100));
  return (
    <form
      className={s.filters}
      key={JSON.stringify(view.range)}
      onSubmit={e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const value = (k: string) => String(form.get(k) || '').trim();
        try {
          const range = {
            from: value('from'),
            to: value('to'),
            categories: value('category')
              .split(/[,，、]/)
              .map(v => v.trim())
              .filter(Boolean),
            min: value('min') ? amountToCents(value('min')) : undefined,
            max: value('max') ? amountToCents(value('max')) : undefined,
          };
          if (!viewSchema.shape.range.safeParse(range).success) throw new Error('请核对日期、分类和金额区间');
          if (
            original.dimension?.startsWith('daily_') &&
            (Date.parse(range.to) - Date.parse(range.from)) / 86400000 > 366
          )
            throw new Error('逐日图请限制在一年内');
          fail('');
          update({ range });
        } catch (e) {
          fail((e as Error).message);
        }
      }}
    >
      <Field label={t('开始日期')}>
        {props => <Input {...props} required type="date" name="from" defaultValue={initial.from} />}
      </Field>
      <Field label={t('结束日期')}>
        {props => <Input {...props} required type="date" name="to" defaultValue={initial.to} />}
      </Field>
      <Field label={t('最低金额')}>
        {props => <Input {...props} inputMode="decimal" name="min" defaultValue={money(initial.min)} />}
      </Field>
      <Field label={t('最高金额')}>
        {props => <Input {...props} inputMode="decimal" name="max" defaultValue={money(initial.max)} />}
      </Field>
      <Field className={s.wide} label={t('分类')}>
        {props => (
          <Input
            {...props}
            name="category"
            placeholder={t('可用逗号分隔多个分类')}
            defaultValue={initial.categories.join(', ')}
          />
        )}
      </Field>
      {error && (
        <p className={s.wide} role="alert">
          {t(error)}
        </p>
      )}
      <div className={s.wide}>
        <Button type="submit" variant="primary" size="sm">
          {t('更新图表')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={e => {
            e.currentTarget.form?.reset();
            update({ range: undefined });
            fail('');
          }}
        >
          {t('恢复原始图表')}
        </Button>
      </div>
    </form>
  );
}
