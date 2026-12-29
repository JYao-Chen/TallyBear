'use client';
import {
  CalendarDays,
  ChartNoAxesCombined,
  Flower2,
  Gift,
  Leaf,
  ReceiptText,
  Snowflake,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useTheme } from '@/components/ThemeProvider';
import { Bear } from './Bear';
import s from './ui.module.css';

export function BearScene({
  scene,
  day,
}: {
  scene: 'greeting' | 'duplicate' | 'month' | 'year' | 'recognition';
  day?: string;
}) {
  const { theme, display } = useTheme();
  if (theme === 'minimal') return null;
  const month = Number(day?.slice(5, 7)),
    date = day?.slice(5, 10);
  const Season =
    date === '01-01' || date === '12-25'
      ? Gift
      : month >= 3 && month <= 5
        ? Flower2
        : month >= 6 && month <= 8
          ? Sun
          : month >= 9 && month <= 11
            ? Leaf
            : Snowflake;
  const pose = {
    greeting: 'hello',
    duplicate: 'thinking',
    recognition: 'peek',
    month: 'overalls',
    year: 'cheer',
  } as const;
  const Icon = {
    greeting: Season,
    duplicate: ReceiptText,
    recognition: ReceiptText,
    month: CalendarDays,
    year: ChartNoAxesCombined,
  }[scene];
  return (
    <span className={s.scene} data-scene={scene} aria-hidden="true">
      <Bear pose={pose[scene]} size={scene === 'greeting' ? 56 : 48} />
      {scene === 'duplicate' ? (
        <>
          <Icon size={20} />
          <Icon size={20} />
        </>
      ) : scene === 'greeting' ? (
        display.seasonal && day && <Season size={17} />
      ) : (
        <>
          <Icon size={21} />
          <Sparkles size={14} />
        </>
      )}
    </span>
  );
}
