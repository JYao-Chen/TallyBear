'use client';
import { useState, useEffect } from 'react';
import { Button, Sheet, ConfirmDialog } from '@/ui';
import { PagedList } from '@/components/PagedList';
import { useI18n } from '@/components/LanguageProvider';
import s from './shell.module.css';
type Device = {
  deviceId: string;
  device: string | null;
  current: boolean;
  signedInAt: string | null;
  expiresAt: string;
};

export function SessionDevices({ onClose }: { onClose: () => void }) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Device[] | null>(null);
  const [selected, select] = useState<Device | null>(null),
    [busy, setBusy] = useState(false),
    [error, fail] = useState('');
  const [retry, reload] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    fail('');
    fetch('/api/sessions', { signal: c.signal })
      .then(async r => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!c.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!c.signal.aborted) fail('读取失败，点击重试');
      });
    return () => c.abort();
  }, [retry]);
  async function end(item: Device) {
    setBusy(true);
    try {
      const r = await fetch('/api/sessions', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceId: item.deviceId }),
      });
      if (!r.ok) throw Error();
      setItems(rows => rows && rows.filter(d => d.deviceId !== item.deviceId));
    } catch {
      fail('退出失败，点击刷新设备列表');
    } finally {
      setBusy(false);
      select(null);
    }
  }
  const label = (d: Device) => d.device || t('未知设备');
  return (
    <Sheet open title={t('登录设备')} onClose={onClose}>
      {error ? (
        <Button onClick={() => reload(n => n + 1)}>{t(error)}</Button>
      ) : !items ? (
        <p role="status">{t('读取中…')}</p>
      ) : (
        <PagedList items={items}>
          {item => (
            <div className={s.device}>
              <span>
                <strong>{label(item)}</strong>
                <small>
                  {item.signedInAt
                    ? t('登录于 {0}', [new Date(item.signedInAt).toLocaleString(locale)])
                    : t('到期时间 {0}', [new Date(item.expiresAt).toLocaleString(locale)])}
                </small>
              </span>
              {item.current ? (
                <strong>{t('当前设备')}</strong>
              ) : (
                <Button size="sm" onClick={() => select(item)}>
                  {t('退出此设备')}
                </Button>
              )}
            </div>
          )}
        </PagedList>
      )}
      {selected && (
        <ConfirmDialog
          open
          title={t('退出此设备')}
          confirmLabel={t('退出登录')}
          busy={busy}
          onCancel={() => select(null)}
          onConfirm={() => end(selected)}
        >
          {t('结束 {0} 上的登录？', [label(selected)])}
        </ConfirmDialog>
      )}
    </Sheet>
  );
}
