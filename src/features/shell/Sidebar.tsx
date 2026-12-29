'use client';
import Link from 'next/link';
import { useMask } from '@/components/ThemeProvider';
import { PanelLeftClose, PanelLeftOpen, NotebookPen, Plus, MessageCircle } from 'lucide-react';
import { useState, useEffect, type ReactNode } from 'react';
import { useI18n } from '@/components/LanguageProvider';
import { useTheme } from '@/components/ThemeProvider';
import { Avatar } from '@/components/ManagementPages';
import { themes } from '@/lib/themes';
import { pathForPage, sectionOf, sections, type PageKey } from '@/lib/routes';
import { Bear } from '@/ui';
import { pageIcons } from './nav-icons';
import s from './shell.module.css';

type Props = {
  page: PageKey;
  user: { name: string; avatar?: string };
  bookSwitcher: ReactNode;
  canWrite: boolean;
  onAccount: () => void;
};

export function Sidebar({ page, user, bookSwitcher, canWrite, onAccount }: Props) {
  const { t } = useI18n();
  const mask = useMask();
  const { theme } = useTheme();
  const active = sectionOf(page);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const narrow = matchMedia('(max-width:1079px)');
    const resize = () => {
      let saved = null;
      try {
        saved = localStorage.getItem('tallybear:compact-sidebar');
      } catch {}
      setCompact(saved === null ? narrow.matches : saved === '1');
    };
    resize();
    narrow.addEventListener('change', resize);
    return () => narrow.removeEventListener('change', resize);
  }, []);
  const label = t(compact ? '展开侧栏' : '收起侧栏');
  return (
    <aside data-compact={compact || undefined} className={s.sidebar} aria-label={t('侧栏')}>
      <Link href="/" className={s.brand} aria-label={t(themes[theme].name)}>
        {theme === 'bear' ? (
          <img src="/brand/tallybear-192.png" width={40} height={40} alt="" />
        ) : (
          <NotebookPen size={28} />
        )}
        <span>
          <strong>{t(themes[theme].name)}</strong>
          <small>{theme === 'bear' ? t('布布 & 一二') : t('个人与家庭财务')}</small>
        </span>
      </Link>
      <button
        className={s.collapse}
        type="button"
        aria-label={label}
        aria-expanded={!compact}
        title={label}
        onClick={() => {
          try {
            localStorage.setItem('tallybear:compact-sidebar', compact ? '0' : '1');
          } catch {}
          setCompact(!compact);
        }}
      >
        {compact ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
      </button>
      {bookSwitcher}
      {canWrite && (
        <Link
          href={pathForPage('entry')}
          className={s.capture}
          aria-label={t('记一笔')}
          title={t('记一笔')}
          aria-current={page === 'entry' ? 'page' : undefined}
        >
          <Plus size={18} />
          <span>{t('记一笔')}</span>
        </Link>
      )}
      <nav className={s.nav} id="primary-navigation" aria-label={t('主要导航')}>
        {sections.map(section => {
          const Icon = pageIcons[section.key];
          return (
            <Link
              key={section.key}
              href={pathForPage(section.key)}
              className={s.navLink}
              aria-label={t(section.label)}
              title={t(section.label)}
              aria-current={active === section.key ? 'page' : undefined}
            >
              <Icon size={19} />
              <span>{t(section.label)}</span>
            </Link>
          );
        })}
      </nav>
      <Link
        href={pathForPage('chat')}
        className={s.assistant}
        aria-label={t(themes[theme].assistant)}
        title={t(themes[theme].assistant)}
        aria-current={page === 'chat' ? 'page' : undefined}
      >
        {compact ? <MessageCircle size={20} /> : <Bear pose="thinking" size={40} />}
        <span>
          {t(themes[theme].assistant)}
          <small>{t('问账、记账、核对')}</small>
        </span>
      </Link>
      <button
        type="button"
        className={s.account}
        aria-label={mask(user.name)}
        title={mask(user.name)}
        onClick={onAccount}
        aria-haspopup="dialog"
      >
        <Avatar value={user.avatar} size={32} />
        <span>{mask(user.name)}</span>
      </button>
    </aside>
  );
}
