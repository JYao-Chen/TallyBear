'use client';
import { useTheme } from '@/components/ThemeProvider';
import s from './ui.module.css';

export type BearPose =
  | 'cheer'
  | 'groceries'
  | 'hello'
  | 'overalls'
  | 'peek'
  | 'quiet'
  | 'thinking'
  | 'together'
  | 'walk'
  | 'welcome';

export function Bear({ pose = 'together', size = 64 }: { pose?: BearPose; size?: number }) {
  const { theme, display, reduceMotion } = useTheme();
  if (theme === 'minimal') return null;
  return (
    <picture className={s.bear + ' bear'} style={{ width: size, height: size }}>
      <img
        src={`/characters/${pose}.${display.still || reduceMotion ? 'png' : 'gif'}`}
        width={size}
        height={size}
        alt=""
      />
    </picture>
  );
}
