'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/client';

const TABS = [
  { href: '/settings/profile', label: 'Profile' },
  { href: '/settings/security', label: 'Security' },
  { href: '/settings/organization', label: 'Organization' },
  { href: '/settings/integrations', label: 'Integrations' },
];

export function SettingsNav() {
  const { t } = useI18n();
  const pathname = usePathname();
  return (
    <nav aria-label={t('Settings')} className="flex gap-1 overflow-x-auto border-b border-border">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'focus-ring -mb-px rounded-t-sm border-b-2 px-3 py-2 text-label whitespace-nowrap transition-colors',
              active ? 'border-accent-solid text-fg' : 'border-transparent text-fg-muted hover:text-fg',
            )}
          >
            {t(tab.label)}
          </Link>
        );
      })}
    </nav>
  );
}
