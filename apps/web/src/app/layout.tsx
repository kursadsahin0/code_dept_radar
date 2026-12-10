import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { Outfit } from 'next/font/google';
import type { ReactNode } from 'react';

import { ThemeProvider } from '@/components/providers/theme-provider';
import { Toaster } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { site } from '@/lib/site';
import { cn } from '@/lib/utils';
import './globals.css';
import { I18nProvider } from '@/lib/i18n/client';
import { getI18n } from '@/lib/i18n/server';

const outfit = Outfit({ subsets: ['latin', 'latin-ext'], variable: '--font-outfit', display: 'swap' });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return {
    metadataBase: site.url,
    title: { default: site.name, template: `%s · ${site.name}` },
    description: t(site.description),
    applicationName: site.name,
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale } = await getI18n();
  // Set per request by src/proxy.ts; the theme script must carry it or the CSP blocks it.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang={locale} data-theme="dark" suppressHydrationWarning className={cn(outfit.variable, GeistSans.variable, GeistMono.variable)}>
      <body className="min-h-dvh">
        <ThemeProvider nonce={nonce}>
          <TooltipProvider delayDuration={400} skipDelayDuration={200}>
            <I18nProvider locale={locale}>
              {children}
              <Toaster />
            </I18nProvider>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
