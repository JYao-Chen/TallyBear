'use client';
import { useState, useEffect } from 'react';
import { Smartphone } from 'lucide-react';
import { Sheet } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export function useInstaller() {
  const [request, prepare] = useState<InstallEvent>();
  const [apple, showHint] = useState(false);
  useEffect(() => {
    if (
      matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone
    )
      return;
    showHint(
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    );
    const ready = (event: Event) => {
      event.preventDefault();
      prepare(event as InstallEvent);
    };
    const done = () => {
      prepare(undefined);
      showHint(false);
    };
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('beforeinstallprompt', ready);
      window.removeEventListener('appinstalled', done);
    };
  }, []);
  return { request, apple, clear: () => prepare(undefined) };
}
export function InstallApp({ installer }: { installer: ReturnType<typeof useInstaller> }) {
  const { t } = useI18n();
  const [open, show] = useState(false);
  if (!installer.request && !installer.apple) return null;
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          if (!installer.request) {
            show(true);
            return;
          }
          try {
            await installer.request.prompt();
            await installer.request.userChoice;
          } finally {
            installer.clear();
          }
        }}
      >
        <Smartphone size={19} />
        {t('添加到主屏幕')}
      </button>
      {open && (
        <Sheet open title={t('添加到主屏幕')} onClose={() => show(false)}>
          <p>{t('在浏览器中打开分享菜单，选择“添加到主屏幕”，再点“添加”。')}</p>
        </Sheet>
      )}
    </>
  );
}
