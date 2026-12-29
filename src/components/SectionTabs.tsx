'use client';
import { navigateTabs } from '@/ui/navigateTabs';
import { useId, type ReactNode } from 'react';
export function SectionTabs({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: string;
  onChange: (key: string) => void;
  items: { key: string; label: ReactNode; content: ReactNode }[];
}) {
  const id = useId();
  return (
    <div className="section-tabs">
      <div role="tablist" aria-label={label} onKeyDown={navigateTabs}>
        {items.map(t => (
          <button
            type="button"
            role="tab"
            id={id + '-tab-' + t.key}
            aria-controls={id + '-panel-' + t.key}
            aria-selected={t.key === value}
            tabIndex={t.key === value ? 0 : -1}
            key={t.key}
            onClick={() => onChange(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {items.map(t => (
        <div
          role="tabpanel"
          id={id + '-panel-' + t.key}
          aria-labelledby={id + '-tab-' + t.key}
          hidden={value !== t.key}
          key={t.key}
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
