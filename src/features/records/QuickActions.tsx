'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, Sheet } from '@/ui';
import { useI18n } from '@/components/LanguageProvider';
import type { ManagedBook } from '@/components/ManagementPages';
import type { LedgerRow } from '@/lib/ledger-types';
import type { Draft } from '@/components/DraftReview';
import { copyEntryDraft, resolveEntryDetail } from '@/lib/entry-detail';
import { recordingDate } from '@/lib/entry-time';
import { newId } from '@/lib/client-id';
import { api } from '@/lib/client-api';
import { CategoryPicker } from '@/components/CategoryPicker';
import { EntryTools } from './EntryRecords';
import s from './records.module.css';

export function QuickActions({
  row,
  book,
  books,
  categories,
  onOpen,
  onDraft,
  onClose,
  onChanged,
}: {
  row: LedgerRow;
  book: string;
  books: ManagedBook[];
  categories: { name: string; icon: string; archived: boolean }[];
  onOpen: (id: string, edit?: boolean) => void;
  onDraft: (v: Draft) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [source, set] = useState<LedgerRow | null>(null),
    [error, fail] = useState(''),
    [busy, working] = useState(false);
  const [category, select] = useState(''),
    [editing, show] = useState(false);
  const canWrite = books.some(b => b.id === book && b.role !== 'viewer');
  useEffect(() => {
    let alive = true;
    resolveEntryDetail(row, book, (b, id) => api('books/' + b + '/transactions?id=' + id))
      .then(v => {
        if (alive) {
          set(v);
          select(v.category);
        }
      })
      .catch(e => {
        if (alive) fail(e.message);
      });
    return () => {
      alive = false;
    };
  }, [row, book]);
  async function reclassify() {
    if (!source) return;
    working(true);
    fail('');
    try {
      await api('books/' + book + '/classify', 'PUT', { id: source.id, version: source.version, category });
      onChanged();
      onClose();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      working(false);
    }
  }
  return (
    <Sheet
      open
      title={source?.title || source?.payee || t('交易操作')}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {error && <p role="alert">{t(error)}</p>}
      {source && (
        <div className={s.edit}>
          <div className={s.row}>
            <Button onClick={() => onOpen(source.id)}>{t('查看详情')}</Button>
            {canWrite && (
              <>
                <Button onClick={() => onOpen(source.id, true)}>{t('修改记录')}</Button>
                <Button onClick={() => onDraft(copyEntryDraft(source, recordingDate(), newId))}>
                  {t('复制为新记录')}
                </Button>
                {source.kind === 'expense' && (
                  <Button
                    onClick={() =>
                      onDraft({
                        id: newId(),
                        kind: 'refund',
                        action: 'create',
                        date: recordingDate(),
                        category: source.category,
                        amount: 0,
                        payee: source.payee,
                        accountId: source.account_id,
                        note: '',
                        refundOf: source.id,
                        platform: source.platform,
                        product: source.product,
                      })
                    }
                  >
                    {t('关联退款')}
                  </Button>
                )}
                {['income', 'expense'].includes(source.kind) && (
                  <Button onClick={() => show(!editing)}>{t('更改分类')}</Button>
                )}
              </>
            )}
          </div>
          {editing && (
            <>
              <CategoryPicker
                label={t('分类')}
                value={category}
                onChange={select}
                disabled={busy}
                options={categories
                  .filter(c => !c.archived)
                  .map(c => ({ value: c.name, label: c.name, icon: c.icon }))}
              />
              <Button disabled={busy || category === source.category} variant="primary" onClick={reclassify}>
                {t('保存分类')}
              </Button>
            </>
          )}
          <EntryTools id={source.id} book={book} canWrite={canWrite} onOpen={onOpen} />
        </div>
      )}
    </Sheet>
  );
}

// Use a deliberate horizontal gesture. Scrolling vertically cancels long press.
export function useEntryGestures(open?: () => void) {
  const touch = useRef<{ x: number; y: number; id: number } | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    used = useRef(false);
  function clear() {
    clearTimeout(timer.current);
    touch.current = null;
  }
  useEffect(() => clear, []);
  function invoke() {
    clear();
    used.current = true;
    open?.();
  }
  if (!open) return {};
  return {
    onPointerDown: (e: React.PointerEvent) => {
      used.current = false;
      clear();
      if (!e.isPrimary || e.pointerType === 'mouse') return;
      touch.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
      timer.current = setTimeout(invoke, 550);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const start = touch.current;
      if (!start || start.id !== e.pointerId) return;
      const dx = Math.abs(e.clientX - start.x),
        dy = Math.abs(e.clientY - start.y);
      if (dy > 12 && dy > dx) return clear();
      if (dx > 10 || dy > 10) clearTimeout(timer.current);
      if (dx > 56 && dx > dy * 2) invoke();
    },
    onPointerCancel: clear,
    onPointerUp: clear,
    onPointerLeave: clear,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (!used.current) invoke();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        invoke();
      }
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (used.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        used.current = false;
      }
    },
  };
}
