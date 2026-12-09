import Link from 'next/link';

import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Button } from '@/components/ui/button';
import { Logo } from './logo';
import { MobileNav } from './mobile-nav';
import { NavLinks } from './nav-links';
import { getI18n } from '@/lib/i18n/server';
import { LanguageSwitcher } from '@/components/layout/language-switcher';

export async function SiteHeader() {
  const { t } = await getI18n();
  return (
    <>
      <a
        href="#main"
        className="focus-ring sr-only z-60 rounded-md bg-surface-elevated px-3 py-2 text-label text-fg focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('Skip to content')}
      </a>
      <div className="border-b border-border-subtle bg-surface px-(--layout-gutter) py-2 text-center text-caption text-fg-muted">
        <span className="mr-1.5 inline-block size-1.5 rounded-full bg-warning align-middle" aria-hidden />
        {t('Code Debt Radar is in early access and free to use.')}{' '}
        <Link href="/about#status" className="focus-ring rounded-xs text-accent-text underline-offset-4 hover:underline">
          {t('Project status')}
        </Link>
      </div>
      <header className="sticky top-0 z-40 border-b border-border-subtle bg-bg/80 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70">
        <div className="mx-auto flex h-(--layout-header-marketing) max-w-content items-center gap-6 px-(--layout-gutter)">
          <Logo />
          <NavLinks className="hidden lg:block" />
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden items-center gap-1 lg:flex">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/sign-in">{t('Sign In')}</Link>
            </Button>
            <Button asChild variant="primary" size="sm" className="hidden sm:inline-flex">
              <Link href="/sign-up">{t('Get Started')}</Link>
            </Button>
            <MobileNav />
          </div>
        </div>
      </header>
    </>
  );
}
