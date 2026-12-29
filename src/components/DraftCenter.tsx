'use client';
import { useEffect, useState } from 'react';
import { Sheet, Button, EmptyState, ListRow } from '@/ui';
import { PagedList } from './PagedList';
import { useI18n } from './LanguageProvider';

type Pending = {
  book: string;
  name: string;
  mode: 'manual' | 'ai';
  count: number;
  images: number;
  updated: string;
};
export function DraftCenter({
  onOpen,
  onClose,
}: {
  onOpen: (book: string, mode: Pending['mode']) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Pending[] | null>(null),
    [retry, reload] = useState(0),
    [error, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fail(false);
    fetch('/api/draft-summary', { signal: controller.signal })
      .then(async r => {
        if (!r.ok) throw Error();
        const result = await r.json();
        if (!controller.signal.aborted) setItems(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [retry]);
  return (
    <Sheet title={t('草稿中心')} open onClose={onClose}>
      {error ? (
        <Button onClick={() => reload(n => n + 1)}>{t('读取失败，点击重试')}</Button>
      ) : !items ? (
        <p role="status">{t('读取中…')}</p>
      ) : !items.length ? (
        <EmptyState title={t('没有待处理草稿')} />
      ) : (
        <PagedList items={items}>
          {item => (
            <ListRow
              onClick={() => onOpen(item.book, item.mode)}
              title={item.name}
              meta={[
                item.mode === 'manual'
                  ? t('手动填写')
                  : item.count
                    ? t('待核对 {0} 笔', [item.count])
                    : t('待识别'),
                item.images ? t('{0} 张图片', [item.images]) : '',
                new Date(item.updated).toLocaleString(locale),
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          )}
        </PagedList>
      )}
    </Sheet>
  );
}
