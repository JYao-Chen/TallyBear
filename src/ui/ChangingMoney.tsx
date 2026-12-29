'use client';
import { useEffect, useRef } from 'react';
import { useTheme } from '@/components/ThemeProvider';
import { useI18n } from '@/components/LanguageProvider';
import { formatMoney } from '@/lib/deployment';

// Show the exact balance in the first frame, including when the tab is in the background.
export function ChangingMoney({ value }: { value: number }) {
  const current = useRef<HTMLElement>(null),
    previous = useRef(value);
  const { reduceMotion } = useTheme();
  const { locale, currency } = useI18n();
  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (reduceMotion || before === value) return;
    const movement = current.current?.animate?.(
      [
        { opacity: 0.58, transform: 'translateY(' + (value > before ? 4 : -4) + 'px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 230, easing: 'ease-out' },
    );
    return () => movement?.cancel();
  }, [value, reduceMotion]);
  return (
    <strong ref={current} style={{ display: 'inline-block' }}>
      {formatMoney(value, { language: locale, currency })}
    </strong>
  );
}
