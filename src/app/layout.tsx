import './globals.css';
import './mobile-refinement.css';
import './desktop-refinement.css';
import './chat.css';
import './workspace-polish.css';
import './receipt-cards.css';
import '@/ui/tokens.css';
import { MobileViewport } from '@/components/MobileViewport';
import { LanguageProvider } from '@/components/LanguageProvider';
import { language, translate } from '@/lib/i18n';
import { deployment } from '@/lib/deployment';
import { checkDeploymentCurrency } from '@/server/deployment';
import { cookies } from 'next/headers';
import { ThemeProvider } from '@/components/ThemeProvider';
import { validTheme, themes } from '@/lib/themes';
export async function generateViewport() {
  const theme = validTheme((await cookies()).get('bubu_theme')?.value);
  return {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover' as const,
    themeColor: (await cookies()).get('tally_mode')?.value === 'dark' ? '#191a1d' : themes[theme].color,
  };
}
export async function generateMetadata() {
  const theme = validTheme((await cookies()).get('bubu_theme')?.value);
  const locale = deployment().language;
  return {
    title: translate(themes[theme].name, locale),
    description: locale === 'en' ? 'AI-assisted personal and family bookkeeping' : '智能个人与家庭账本',
    manifest:
      locale === 'en'
        ? themes[theme].manifest.replace('.webmanifest', '-en.webmanifest')
        : themes[theme].manifest,
    appleWebApp: { capable: true, title: themes[theme].name, statusBarStyle: 'default' },
    icons: { icon: themes[theme].icon, apple: themes[theme].icon },
  };
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const theme = validTheme((await cookies()).get('bubu_theme')?.value);
  const locale = deployment().language;
  const config = await checkDeploymentCurrency();
  const flags = (await cookies()).get('tally_display')?.value ?? '';
  const display = {
    mask: flags.includes('p'),
    reduced: flags.includes('r'),
    still: flags.includes('s'),
    seasonal: flags.includes('d'),
  };
  const dark = (await cookies()).get('tally_mode')?.value === 'dark';
  return (
    <html
      data-motion={display.reduced ? 'reduce' : 'auto'}
      data-mode={dark ? 'dark' : 'light'}
      lang={locale}
      data-theme={theme}
      data-currency={config.currency}
    >
      <head>
        <link rel="stylesheet" href="/fonts/wenkai.css" />
      </head>
      <body>
        <MobileViewport />
        <LanguageProvider initial={locale} currency={config.currency}>
          <ThemeProvider initial={theme} initialDark={dark} initialDisplay={display}>
            {children}
          </ThemeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
import '../components/transaction-balances.css';

import '../components/discussion.css';

import '../components/expense-claims.css';

import './task-layout.css';
