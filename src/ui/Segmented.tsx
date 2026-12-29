import type { ReactNode } from 'react';
import { navigateTabs } from './navigateTabs';
import s from './ui.module.css';

type Option<T extends string> = { value: T; label: ReactNode; disabled?: boolean };

/** Small set of mutually exclusive choices (entry kind, range, basis). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  tabs,
  className,
}: {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  tabs?: boolean;
  className?: string;
}) {
  return (
    <div
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      onKeyDown={tabs ? navigateTabs : undefined}
      className={[s.segmented, className].filter(Boolean).join(' ')}
    >
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          className={s.segment}
          role={tabs ? 'tab' : undefined}
          tabIndex={
            tabs && options.some(item => item.value === value && !item.disabled)
              ? o.value === value
                ? 0
                : -1
              : undefined
          }
          aria-selected={tabs ? o.value === value : undefined}
          aria-pressed={tabs ? undefined : o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
