'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useI18n } from './LanguageProvider';
import { themes, type Theme } from '@/lib/themes';
type Display = { mask: boolean; reduced: boolean; still: boolean; seasonal: boolean };
const defaults: Display = { mask: false, reduced: false, still: false, seasonal: false };
const ThemeContext = createContext<{
  theme: Theme;
  dark: boolean;
  display: Display;
  reduceMotion: boolean;
  setDisplay: (value: Display) => void;
  setDark: (dark: boolean) => void;
  setTheme: (theme: Theme) => void;
}>({
  theme: 'bear',
  dark: false,
  display: defaults,
  reduceMotion: true,
  setDisplay: () => {},
  setDark: () => {},
  setTheme: () => {},
});
export const useTheme = () => useContext(ThemeContext);
export function useMask() {
  const { display } = useTheme();
  return <T extends string | null | undefined>(value: T) => (display.mask && value ? '••••' : value);
}
export function ThemeProvider({
  initial,
  initialDark = false,
  initialDisplay = defaults,
  children,
}: {
  initial: Theme;
  initialDark?: boolean;
  initialDisplay?: Display;
  children: ReactNode;
}) {
  const { t: tr, locale } = useI18n();
  const [display, setDisplay] = useState(initialDisplay);
  const [systemMotion, setSystemMotion] = useState(true);
  const reduceMotion = display.reduced || systemMotion;
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemMotion(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const flags =
      (display.mask ? 'p' : '') +
      (display.reduced ? 'r' : '') +
      (display.still ? 's' : '') +
      (display.seasonal ? 'd' : '');
    document.documentElement.dataset.motion = display.reduced ? 'reduce' : 'auto';
    document.cookie = `tally_display=${flags};path=/;max-age=31536000;SameSite=Lax${location.protocol === 'https:' ? ';Secure' : ''}`;
  }, [display]);
  const [dark, setDark] = useState(initialDark);
  const [theme, setTheme] = useState<Theme>(initial);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = dark ? 'dark' : 'light';
    document.cookie = `tally_mode=${dark ? 'dark' : 'light'};path=/;max-age=31536000;SameSite=Lax${location.protocol === 'https:' ? ';Secure' : ''}`;
    document.cookie = `bubu_theme=${theme};path=/;max-age=31536000;SameSite=Lax${location.protocol === 'https:' ? ';Secure' : ''}`;
    document.title = tr(themes[theme].name);
    document.querySelector('link[rel="icon"]')?.setAttribute('href', themes[theme].icon);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#191a1d' : themes[theme].color);
    document
      .querySelector('link[rel="manifest"]')
      ?.setAttribute(
        'href',
        locale === 'en'
          ? themes[theme].manifest.replace('.webmanifest', '-en.webmanifest')
          : themes[theme].manifest,
      );
  }, [theme, locale, dark]);
  return (
    <ThemeContext.Provider value={{ theme, setTheme, dark, setDark, display, setDisplay, reduceMotion }}>
      {children}
    </ThemeContext.Provider>
  );
}
