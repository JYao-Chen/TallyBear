'use client';
import { useEffect, useRef, useState } from 'react';
import { Files, Command, EyeOff, Eye, Moon, Sun, PenLine, MessageCircle } from 'lucide-react';
import { useI18n } from '@/components/LanguageProvider';
import { IconButton, Button, Sheet, Input } from '@/ui';
import { pageIcons } from './nav-icons';
import { type PageKey } from '@/lib/routes';
import { useTheme } from '@/components/ThemeProvider';
import s from './shell.module.css';

type Props = {
  canWrite: boolean;
  page: PageKey;
  onNavigate: (key: PageKey) => void;
  onAssistant: () => void;
  onManual: () => void;
  onDrafts: () => void;
};
export function WorkspaceTools({ page, onNavigate, onAssistant, onManual, canWrite, onDrafts }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false),
    [q, setQuery] = useState('');
  const curtain = useRef<HTMLDialogElement>(null);
  const { dark, setDark } = useTheme();
  const actions = [
    { label: t('草稿中心'), Icon: Files, run: onDrafts, shortcut: '' },
    ...(canWrite ? [{ label: t('手动记一笔'), Icon: PenLine, run: onManual, shortcut: 'Alt + N' }] : []),
    ...(page !== 'chat'
      ? [{ label: t('侧边助手'), Icon: MessageCircle, run: onAssistant, shortcut: 'Alt + J' }]
      : []),
    { label: t('遮住账目'), Icon: EyeOff, run: () => curtain.current?.showModal(), shortcut: 'Alt + H' },
    {
      label: t(dark ? '浅色模式' : '深色模式'),
      Icon: dark ? Sun : Moon,
      run: () => setDark(!dark),
      shortcut: '',
    },
    ...(
      [
        'home',
        'entries',
        'insights',
        'products',
        'budget',
        'activities',
        'accounts',
        'schedules',
        'families',
        'chat',
        'help',
      ] as const
    ).map((key, i) => ({
      label: t(
        [
          '首页',
          '流水',
          '收支分析',
          '商品价格',
          '预算',
          '活动',
          '钱包资产',
          '计划与分摊',
          '家庭',
          '智能对话',
          '使用说明',
        ][i],
      ),
      Icon: pageIcons[key],
      run: () => onNavigate(key),
      shortcut: '',
    })),
  ].filter(a => a.label.toLowerCase().includes(q.trim().toLowerCase()));
  function run(action: () => void) {
    setOpen(false);
    requestAnimationFrame(action);
  }
  function launch() {
    setQuery('');
    setOpen(true);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.repeat || e.defaultPrevented) return;
      if (e.altKey && e.code === 'KeyH') {
        e.preventDefault();
        if (curtain.current?.open) curtain.current.close();
        else curtain.current?.showModal();
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'Slash') {
        e.preventDefault();
        launch();
      }
      if (e.altKey && e.code === 'KeyN' && canWrite) {
        e.preventDefault();
        onManual();
      }
      if (e.altKey && e.code === 'KeyJ' && page !== 'chat') {
        e.preventDefault();
        onAssistant();
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [page, canWrite, onAssistant, onManual]);
  return (
    <>
      <IconButton label={t('快捷操作')} aria-keyshortcuts="Control+/" onClick={launch}>
        <Command size={18} />
      </IconButton>
      <IconButton
        className={s.desktopAction}
        label={t('遮住账目')}
        onClick={() => curtain.current?.showModal()}
      >
        <EyeOff size={18} />
      </IconButton>
      {page !== 'chat' && (
        <IconButton className={s.desktopAction} label={t('侧边助手')} onClick={onAssistant}>
          <MessageCircle size={18} />
        </IconButton>
      )}
      {open && (
        <Sheet open picker title={t('快捷操作')} onClose={() => setOpen(false)}>
          <Input
            type="search"
            autoFocus
            aria-label={t('查找页面或操作')}
            placeholder={t('查找页面或操作')}
            value={q}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && actions[0]) run(actions[0].run);
            }}
          />
          <div className={s.menuList}>
            {actions.map(({ Icon, label, run: action, shortcut }) => (
              <button key={label} type="button" onClick={() => run(action)}>
                <Icon size={18} />
                {label}
                {shortcut && <kbd>{shortcut}</kbd>}
              </button>
            ))}
            {!actions.length && <p>{t('没有匹配结果')}</p>}
          </div>
        </Sheet>
      )}
      <dialog className={s.curtain} ref={curtain} aria-label={t('已遮住账目')}>
        <Button onClick={() => curtain.current?.close()} icon={<Eye size={18} />}>
          {t('恢复显示')}
        </Button>
      </dialog>
    </>
  );
}
