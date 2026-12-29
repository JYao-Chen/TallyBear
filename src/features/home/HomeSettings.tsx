'use client';
import { useState, useEffect } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { CheckboxRow, IconButton, Sheet } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';

const labels = {
  trend: '累计净支出',
  quick: '快速记账',
  recent: '最近的记录',
  family: '家庭账单与消息',
  activities: '进行中的活动',
  forecast: '可支配余额',
  captureFirst: '快速记账置顶',
};
const defaults = {
  trend: true,
  quick: true,
  recent: true,
  family: true,
  activities: true,
  forecast: false,
  captureFirst: false,
};
export function useHomeSettings(user?: string) {
  const [prefs, setPrefs] = useState(defaults);
  const [error, fail] = useState(false);
  const key = 'tallybear:home:' + user;
  useEffect(() => {
    if (!user) return;
    const values = { ...defaults };
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      for (const k of Object.keys(defaults) as (keyof typeof defaults)[])
        if (typeof saved[k] === 'boolean') values[k] = saved[k];
    } catch {
      fail(true);
    }
    setPrefs(values);
  }, [key, user]);
  return {
    prefs,
    error,
    update: (name: keyof typeof defaults, checked: boolean) => {
      const next = { ...prefs, [name]: checked };
      setPrefs(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
        fail(false);
      } catch {
        fail(true);
      }
    },
  };
}

export function HomeSettings({ settings }: { settings: ReturnType<typeof useHomeSettings> }) {
  const { t } = useI18n();
  const [open, show] = useState(false);
  return (
    <>
      <IconButton label={t('自定义首页')} onClick={() => show(true)}>
        <SlidersHorizontal size={17} />
      </IconButton>
      <Sheet open={open} title={t('自定义首页')} onClose={() => show(false)}>
        {(Object.keys(labels) as (keyof typeof defaults)[]).map(key => (
          <CheckboxRow
            key={key}
            title={t(labels[key])}
            checked={settings.prefs[key]}
            disabled={key === 'captureFirst' && !settings.prefs.quick}
            onChange={e => settings.update(key, e.target.checked)}
          />
        ))}
        {settings.error && <p role="alert">{t('此浏览器无法保存显示偏好')}</p>}
      </Sheet>
    </>
  );
}
