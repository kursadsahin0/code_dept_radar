import Link from 'next/link';

import { ThemeToggle } from '@/components/layout/theme-toggle';
import { FOOTER_NAV } from '@/content/navigation';
import { Logo } from './logo';
import { getI18n } from '@/lib/i18n/server';
import { LanguageSwitcher } from '@/components/layout/language-switcher';

export async function SiteFooter() {
  const { t } = await getI18n();
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-border-subtle bg-surface">
      <div className="mx-auto grid max-w-content gap-10 px-(--layout-gutter) py-14 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="flex flex-col gap-3">
          <Logo />
          <p className="max-w-xs text-label font-normal text-fg-muted">
            {t('Find, measure and reduce technical debt. Free during early access.')}
          </p>
        </div>
        {FOOTER_NAV.map((column) => (
          <nav key={column.title} aria-label={t(column.title)}>
            <h2 className="text-caption font-medium text-fg">{t(column.title)}</h2>
            <ul className="mt-3 flex flex-col gap-2">
              {column.items.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="focus-ring rounded-xs text-label font-normal text-fg-muted hover:text-fg">
                    {t(item.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border-subtle">
        <div className="mx-auto flex max-w-content items-center justify-between gap-4 px-(--layout-gutter) py-4 text-caption text-fg-subtle">
          <p>© {year} Code Debt Radar</p>
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>
      </div>
    </footer>
  );
}
