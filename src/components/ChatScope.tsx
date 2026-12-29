'use client';
import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Button, CheckboxRow, Sheet } from '@/ui';
import { useI18n } from './LanguageProvider';
import s from './FinanceComposer.module.css';

export function ChatScope({
  books,
  current,
  selected,
  onChange,
  includePrior,
  history,
  busy,
}: {
  books: { id: string; name: string }[];
  current: string;
  selected?: string[];
  onChange: (ids?: string[]) => void;
  includePrior: boolean;
  history: (v: boolean) => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const label = !selected
    ? t('全部账本')
    : selected.length === 1 && selected[0] === current
      ? t('当前账本')
      : t('已选账本') + ' · ' + selected.length;
  return (
    <>
      <button
        disabled={busy}
        className={s.scope}
        type="button"
        aria-haspopup="dialog"
        aria-label={t('分析范围') + ' · ' + label}
        title={label}
        data-limited={!!selected || undefined}
        onClick={() => setOpen(true)}
      >
        <BookOpen size={17} />
        <span>{label}</span>
      </button>
      {open && (
        <Sheet
          open
          title={t('分析范围')}
          onClose={() => setOpen(false)}
          footer={
            <Button variant="primary" onClick={() => setOpen(false)}>
              {t('完成')}
            </Button>
          }
        >
          <div className="scope-shortcuts">
            <Button
              aria-pressed={selected?.length === 1 && selected[0] === current}
              onClick={() => onChange([current])}
            >
              {t('当前账本')}
            </Button>
            <Button aria-pressed={!selected} onClick={() => onChange()}>
              {t('全部账本')}
            </Button>
          </div>
          <div className={s.books}>
            {books.map(book => {
              const ids = selected ?? books.map(b => b.id);
              const checked = ids.includes(book.id);
              return (
                <CheckboxRow
                  key={book.id}
                  title={book.name}
                  checked={checked}
                  disabled={checked && ids.length === 1}
                  onChange={() => onChange(checked ? ids.filter(id => id !== book.id) : [...ids, book.id])}
                />
              );
            })}
            <CheckboxRow
              title={t('引用本次范围内的历史问答')}
              checked={includePrior}
              onChange={e => history(e.target.checked)}
            />
            <p>
              {t(
                selected
                  ? '仅查询所选账本的流水、商品和预算。跨账本操作、钱包、记忆和图片识别已暂停。'
                  : '助手可查询你有权限的账本、钱包和家庭资料，按需使用已启用的记账偏好。',
              )}
            </p>
          </div>
        </Sheet>
      )}
    </>
  );
}
