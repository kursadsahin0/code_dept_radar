'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

const TABS = [
  { segment: '', label: 'Overview' },
  { segment: '/repository', label: 'Repository' },
  { segment: '/analyses', label: 'Analysis history' },
  { segment: '/analytics', label: 'Analytics' },
  { segment: '/reports', label: 'Reports' },
  { segment: '/rules', label: 'Rules' },
  { segment: '/settings', label: 'Settings' },
];

export function ProjectNav({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const base = `/projects/${projectId}`;
  return (
    <nav aria-label={t('Project sections')} className="mb-6 flex gap-1 overflow-x-auto border-b border-border">
      {TABS.map((tab) => {
        const href = `${base}${tab.segment}`;
        const active = tab.segment === '/analyses' || tab.segment === '/reports' ? pathname.startsWith(href) : pathname === href;
        return (
          <Link
            key={tab.segment}
            href={href}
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
