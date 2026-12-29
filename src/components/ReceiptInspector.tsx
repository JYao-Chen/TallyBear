'use client';
import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button, Money } from '@/ui';
import type { ReceiptMark } from '@/lib/receipt-marks';
import { useI18n } from './LanguageProvider';
import styles from './DraftReview.module.css';

export function ReceiptInspector({ files, marks = [] }: { files: string[]; marks?: ReceiptMark[] }) {
  const { t } = useI18n();
  const [selected, pick] = useState<ReceiptMark>();
  const [focus, choose] = useState<string>();
  const viewport = useRef<HTMLDivElement>(null);
  const opened = selected?.file || focus;
  const visible = marks.filter(mark => files.includes(mark.file));
  const [left, top, right, bottom] = selected?.box || [0, 0, 0, 0];
  const [error, fail] = useState(false);
  function center() {
    const el = viewport.current;
    if (!el) return;
    el.scrollTop = (el.scrollHeight * (top + bottom)) / 2000 - el.clientHeight / 2;
    el.scrollLeft = (el.scrollWidth * (left + right)) / 2000 - el.clientWidth / 2;
  }
  useEffect(() => {
    center();
  }, [opened, left, top, right, bottom]);
  return (
    <aside className={styles.receipts} aria-label={t('本批原图')}>
      <div className={styles.film}>
        {files.map((file, i) => (
          <button
            type="button"
            key={file}
            aria-pressed={file === opened}
            onClick={() => {
              fail(false);
              pick(undefined);
              choose(file);
            }}
          >
            <img
              loading="lazy"
              src={'/api/receipts/' + encodeURIComponent(file) + '?preview=1'}
              alt={t('凭证 {0}', [i + 1])}
            />
          </button>
        ))}
      </div>
      {!!visible.length && (
        <div className={styles.film} role="group" aria-label={t('在原图中定位')}>
          {visible.map((mark, i) => (
            <Button
              key={i}
              size="sm"
              aria-pressed={selected === mark}
              onClick={() => {
                fail(false);
                pick(mark);
              }}
            >
              {mark.field === 'amount' ? (
                <>
                  {t('金额')} <Money value={Number(mark.label)} />
                </>
              ) : mark.field === 'order' ? (
                t('订单号')
              ) : (
                mark.label
              )}
            </Button>
          ))}
        </div>
      )}
      {opened && (
        <>
          <div ref={viewport} className={styles.viewer}>
            {error ? (
              <p role="alert">{t('原图已过期或不可读取')}</p>
            ) : (
              <div
                className={styles.paper}
                style={{
                  width: selected ? Math.min(230, Math.max(100, 65000 / (right - left))) + '%' : '100%',
                }}
              >
                <img
                  key={opened}
                  onLoad={center}
                  onError={() => fail(true)}
                  src={'/api/receipts/' + encodeURIComponent(opened)}
                  alt={t('凭证 {0}', [files.indexOf(opened) + 1])}
                />
                {selected && (
                  <i
                    data-highlight={selected.field}
                    aria-hidden="true"
                    style={{
                      top: top / 10 + '%',
                      left: left / 10 + '%',
                      width: (right - left) / 10 + '%',
                      height: (bottom - top) / 10 + '%',
                    }}
                  />
                )}
              </div>
            )}
          </div>
          <div className={styles.full}>
            <a href={'/api/receipts/' + encodeURIComponent(opened)} target="_blank" rel="noopener noreferrer">
              {t('查看原图')} <ExternalLink size={13} />
            </a>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                pick(undefined);
                choose(undefined);
              }}
            >
              {t('收起原图')}
            </Button>
          </div>
        </>
      )}
    </aside>
  );
}
