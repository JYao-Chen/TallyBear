'use client';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { z } from 'zod';
import { Button, IconButton, Input, ConfirmDialog } from '@/ui';
import { detailSorts } from '@/lib/detail-sort';
import { useI18n } from './LanguageProvider';
import s from './RecordsPanel.module.css';

const amount = z.string().regex(/^(?:\d{1,12}(?:\.\d{1,2})?)?$/);
const preset = z.object({
  name: z.string().min(1).max(40),
  q: z.string().max(200),
  category: z.array(z.string()),
  kind: z.enum(['all', 'income', 'expense', 'refund', 'transfer']),
  account: z.string(),
  sort: z.enum(detailSorts),
  amounts: z.object({ min: amount, max: amount }),
});
type Preset = z.infer<typeof preset>;
type Options = Omit<Preset, 'name' | 'kind'> & { kind: string };

export function SavedFilters({
  storageKey,
  current,
  onApply,
}: {
  storageKey: string;
  current: Options;
  onApply: (item: Preset) => void;
}) {
  const { t } = useI18n();
  const [presets, setPresets] = useState<Preset[]>(() => {
    try {
      return preset.array().parse(JSON.parse(localStorage.getItem(storageKey) || '[]'));
    } catch {
      return [];
    }
  });
  const [name, setName] = useState(''),
    [error, fail] = useState(''),
    [removing, remove] = useState('');
  function update(list: Preset[]) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(list));
      setPresets(list);
      setName('');
      fail('');
    } catch {
      fail('无法在此浏览器保存筛选');
    }
  }
  function save() {
    const value = preset.safeParse({ ...current, name: name.trim() });
    if (
      !value.success ||
      (current.amounts.max && Number(current.amounts.min) > Number(current.amounts.max))
    ) {
      fail('请检查筛选名称、关键词和金额范围');
      return;
    }
    if (presets.some(p => p.name === value.data.name)) {
      fail('筛选名称已存在');
      return;
    }
    update([...presets, value.data]);
  }
  return (
    <details className={s.saved}>
      <summary>
        {t('常用筛选')} · {presets.length}
      </summary>
      {presets.map(p => (
        <div className={s.savedRow} key={p.name}>
          <Button onClick={() => onApply(p)}>{p.name}</Button>
          <IconButton label={t('删除筛选 {0}', [p.name])} onClick={() => remove(p.name)}>
            <Trash2 size={16} />
          </IconButton>
        </div>
      ))}
      <div className={s.savedRow}>
        <Input
          aria-label={t('筛选名称')}
          placeholder={t('筛选名称')}
          value={name}
          maxLength={40}
          onChange={e => setName(e.target.value)}
        />
        <Button disabled={!name.trim()} onClick={save}>
          {t('保存到此浏览器')}
        </Button>
      </div>
      {error && <p role="alert">{t(error)}</p>}
      <ConfirmDialog
        open={!!removing}
        title={t('删除筛选 {0}', [removing])}
        onCancel={() => remove('')}
        onConfirm={() => {
          update(presets.filter(p => p.name !== removing));
          remove('');
        }}
        confirmLabel={t('删除')}
      >
        {t('仅移除筛选条件，保留账目。')}
      </ConfirmDialog>
    </details>
  );
}
