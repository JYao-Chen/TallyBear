'use client';
import { useI18n } from '@/components/LanguageProvider';
import { Button } from './Button';
import { Bear } from './Bear';
import s from './ui.module.css';

export function LoadingRows({ count = 3 }: { count?: number }) {
  const { t } = useI18n();
  return (
    <div className={s.placeholders} role="status" aria-label={t('读取中…')} aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}
export function ReadFailure({ error, retry }: { error?: string; retry: () => void }) {
  const { t } = useI18n();
  return (
    <div className={s.retry} role="alert">
      <Bear pose="thinking" size={42} />
      <span>{error ? t(error) : t('页面载入失败')}</span>
      <Button onClick={retry}>{t('重试')}</Button>
    </div>
  );
}
