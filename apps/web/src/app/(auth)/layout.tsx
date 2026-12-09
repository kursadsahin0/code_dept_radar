import Link from 'next/link';
import type { ReactNode } from 'react';

import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Logo } from '@/components/marketing/logo';
import { getI18n } from '@/lib/i18n/server';
import { LanguageSwitcher } from '@/components/layout/language-switcher';

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = await getI18n();
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="hero-glow pointer-events-none absolute inset-0" aria-hidden />
      <div className="hero-grid pointer-events-none absolute inset-0 opacity-70" aria-hidden />
      <header className="relative flex h-(--layout-header-marketing) items-center justify-between px-(--layout-gutter)">
        <Logo />
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>
      <main id="main" className="relative flex flex-1 items-start justify-center px-4 pt-8 pb-16 sm:items-center sm:pt-0">
        <div className="w-full">{children}</div>
      </main>
      <footer className="relative flex justify-center gap-4 pb-6 text-caption text-fg-subtle">
        <Link href="/privacy" className="focus-ring rounded-xs hover:text-fg">
          {t('Privacy')}
        </Link>
        <Link href="/terms" className="focus-ring rounded-xs hover:text-fg">
          {t('Terms')}
        </Link>
      </footer>
    </div>
  );
}
