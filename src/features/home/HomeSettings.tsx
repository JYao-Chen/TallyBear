'use client';
import { useState, useEffect, type ReactNode } from 'react';
import { SlidersHorizontal, ChevronUp, ChevronDown } from 'lucide-react';
import { CheckboxRow, IconButton, Sheet } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import s from './home.module.css';

const labels = {
  overview: '本月概况',
  trend: '累计净支出',
  quick: '快速记账',
  brief: '今日待办',
  insight: '消费发现',
  recent: '最近的记录',
  family: '家庭账单与消息',
  activities: '进行中的活动',
  forecast: '可支配余额',
};
type Module = keyof typeof labels;
const order = Object.keys(labels) as Module[];
const defaults = {
  overview: true,
  trend: true,
  quick: true,
  brief: true,
  insight: true,
  recent: true,
  family: true,
  activities: true,
  forecast: false,
};
export function useHomeSettings(user?: string) {
  const [prefs, set] = useState({ ...defaults, order, merchants: true, categories: true });
  const [error, fail] = useState(false);
  const key = 'tallybear:home:' + user;
  useEffect(() => {
    if (!user) return;
    const next = { ...defaults, order, merchants: true, categories: true };
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      for (const k of [...order, 'merchants', 'categories'] as const)
        if (typeof saved[k] === 'boolean') next[k] = saved[k];
      const first = Array.isArray(saved.order)
        ? saved.order.filter((k: Module) => order.includes(k))
        : saved.captureFirst
          ? ['quick']
          : [];
      next.order = [...new Set<Module>([...first, ...order])];
    } catch {
      fail(true);
    }
    set(next);
  }, [key, user]);
  function update(next: typeof prefs) {
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      fail(false);
    } catch {
      fail(true);
    }
  }
  return {
    prefs,
    error,
    update,
    move: (i: number, by: number) => {
      const copy = [...prefs.order];
      [copy[i], copy[i + by]] = [copy[i + by], copy[i]];
      update({ ...prefs, order: copy });
    },
  };
}
type Settings = ReturnType<typeof useHomeSettings>;
export function HomeSettings({ settings }: { settings: Settings }) {
  const { t } = useI18n();
  const [open, show] = useState(false);
  const { prefs, move } = settings;
  return (
    <>
      <IconButton label={t('自定义首页')} onClick={() => show(true)}>
        <SlidersHorizontal size={17} />
      </IconButton>
      <Sheet open={open} title={t('自定义首页')} onClose={() => show(false)}>
        {prefs.order.map((key, i) => (
          <div key={key} className={s.preference}>
            <CheckboxRow
              title={t(labels[key])}
              checked={prefs[key]}
              onChange={e => settings.update({ ...prefs, [key]: e.target.checked })}
            />
            <IconButton disabled={!i} label={t('上移 {0}', [t(labels[key])])} onClick={() => move(i, -1)}>
              <ChevronUp size={16} />
            </IconButton>
            <IconButton
              disabled={i === order.length - 1}
              label={t('下移 {0}', [t(labels[key])])}
              onClick={() => move(i, 1)}
            >
              <ChevronDown size={16} />
            </IconButton>
          </div>
        ))}
        {prefs.insight && (
          <fieldset className={s.topics}>
            <legend>{t('消费发现')}</legend>
            <CheckboxRow
              title={t('常去商家')}
              checked={prefs.merchants}
              onChange={e => settings.update({ ...prefs, merchants: e.target.checked })}
            />
            <CheckboxRow
              title={t('主要支出分类')}
              checked={prefs.categories}
              onChange={e => settings.update({ ...prefs, categories: e.target.checked })}
            />
          </fieldset>
        )}
        {settings.error && <p role="alert">{t('此浏览器无法保存显示偏好')}</p>}
      </Sheet>
    </>
  );
}

export function HomeGrid({
  settings,
  sections,
}: {
  settings: Settings;
  sections: Record<Module, ReactNode>;
}) {
  const { prefs } = settings;
  return (
    <div className={s.modules}>
      {prefs.order
        .filter(k => prefs[k] && sections[k])
        .map(k => (
          <div key={k} data-module={k} className={s.module}>
            {sections[k]}
          </div>
        ))}
    </div>
  );
}
