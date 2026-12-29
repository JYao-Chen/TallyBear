'use client';
import Link from 'next/link';
import { useMask } from '@/components/ThemeProvider';
import { useState } from 'react';
import { Monitor } from 'lucide-react';
import { InstallApp, useInstaller } from './InstallApp';
import { SessionDevices } from './SessionDevices';
import { LogOut, Moon, Sun } from 'lucide-react';
import { useI18n } from '@/components/LanguageProvider';
import { useTheme } from '@/components/ThemeProvider';
import { Avatar } from '@/components/BookIdentity';
import { themes } from '@/lib/themes';
import { pathForPage, type PageKey } from '@/lib/routes';
import { Sheet } from '@/ui';
import { pageIcons } from './nav-icons';
import s from './shell.module.css';

type Props = {
  open: boolean;
  onClose: () => void;
  user: { name: string; username: string; avatar?: string; admin?: boolean };
  busy: boolean;
  onLogout: () => void;
};

/** Avatar menu: settings and help live here; on phones it also reaches the sections missing from the tab bar. */
export function AccountMenu({ open, onClose, user, busy, onLogout }: Props) {
  const { t } = useI18n();
  const [devices, showDevices] = useState(false);
  const installer = useInstaller();
  const mask = useMask();
  const { theme, dark, setDark } = useTheme();
  const item = (key: PageKey, label: string) => {
    const Icon = pageIcons[key];
    return (
      <Link key={key} href={pathForPage(key)} onClick={onClose}>
        <Icon size={19} />
        {t(label)}
      </Link>
    );
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('我的')}>
      <div className={s.menuUser}>
        <Avatar value={user.avatar} size={44} />
        <span>
          <strong>{mask(user.name)}</strong>
          <small>@{mask(user.username)}</small>
        </span>
      </div>
      <div className={s.menuList}>
        <div className={s.mobileOnly}>
          {item('accounts', '钱包与计划')}
          {item('families', '家庭')}
          {item('chat', themes[theme].assistant)}
        </div>
        {item('profile', '个人资料与画像')}
        <div className={s.menuGroup}>{t('设置')}</div>
        <button type="button" onClick={() => setDark(!dark)}>
          {dark ? <Sun size={19} /> : <Moon size={19} />}
          {t(dark ? '浅色模式' : '深色模式')}
        </button>
        <button type="button" onClick={() => showDevices(true)}>
          <Monitor size={19} />
          {t('登录设备')}
        </button>
        {devices && <SessionDevices onClose={() => showDevices(false)} />}
        <InstallApp installer={installer} />
        {item('settings', '账本设置')}
        {item('books', '账本管理')}
        {user.admin && item('users', '用户管理')}
        {item('help', '使用说明')}
        <button type="button" disabled={busy} onClick={onLogout}>
          <LogOut size={19} />
          {t('退出登录')}
        </button>
      </div>
    </Sheet>
  );
}
