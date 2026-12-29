'use client';
import { useState } from 'react';
import { UserRound, ChevronDown, Settings2, Check } from 'lucide-react';
import { Button, Sheet, Input, ListRow } from '@/ui';
import { useI18n } from './LanguageProvider';
import { SymbolIcon } from './VisualSelect';
import { PagedList } from './PagedList';
import styles from './ManagementPages.module.css';
import type { ManagedBook } from './ManagementPages';
export function Avatar({ value, size = 40 }: { value?: string; size?: number }) {
  return (
    <span className={styles.profileAvatar} style={{ width: size, height: size }}>
      {value?.startsWith('data:image/') ? (
        <img src={value} width={size} height={size} alt="" />
      ) : !value || value === '🧸' ? (
        <UserRound size={Math.round(size * 0.62)} aria-hidden />
      ) : (
        <SymbolIcon icon={value} size={size} fallback="user" />
      )}
    </span>
  );
}
export function BookSwitcher({
  books,
  current,
  onSelect,
  onManage,
}: {
  books: ManagedBook[];
  current: string;
  onSelect: (id: string) => void;
  onManage: () => void;
}) {
  const { t: tr } = useI18n();
  const [open, setOpen] = useState(false),
    [q, setQ] = useState('');
  const selected = books.find(b => b.id === current);
  return (
    <>
      <Button
        className={styles.bookSwitchTrigger}
        aria-label={tr('切换账本')}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <SymbolIcon icon={selected?.icon || '📒'} size={32} />
        <span>
          <strong>{selected?.name || tr('选择账本')}</strong>
          <small>{selected?.kind === 'private' ? tr('私人空间') : tr('共享账本')}</small>
        </span>
        <ChevronDown size={16} />
      </Button>
      {open && (
        <Sheet open closeLabel={tr('关闭弹窗')} title={tr('切换账本')} onClose={() => setOpen(false)}>
          <Input
            className={styles.search}
            placeholder={tr('搜索账本')}
            aria-label={tr('搜索账本')}
            value={q}
            onChange={e => setQ(e.target.value)}
          />
          <div className={styles.bookSwitchList}>
            {
              <PagedList items={books.filter(b => b.name.includes(q))} resetKey={q}>
                {b => (
                  <ListRow
                    key={b.id}
                    selected={b.id === current}
                    leading={<SymbolIcon icon={b.icon || '📒'} size={40} />}
                    title={b.name}
                    meta={
                      (b.kind === 'private' ? tr('仅自己可见') : tr('已授权成员共享')) +
                      ' · ' +
                      (b.role === 'viewer' ? tr('只读') : tr('可记账'))
                    }
                    end={b.id === current ? <Check size={18} aria-label={tr('当前账本')} /> : undefined}
                    onClick={() => {
                      onSelect(b.id);
                      setOpen(false);
                    }}
                  />
                )}
              </PagedList>
            }
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              setOpen(false);
              onManage();
            }}
          >
            <Settings2 size={18} />
            {tr('管理所有账本')}
          </Button>
        </Sheet>
      )}
    </>
  );
}
