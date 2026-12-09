'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { PRIMARY_NAV } from '@/content/navigation';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/client';

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Desktop primary navigation with active state. */
export function NavLinks({ className }: { className?: string | undefined }) {
  const { t } = useI18n();
  const pathname = usePathname();
  return (
    <nav aria-label={t('Main')} className={className}>
      <ul className="flex items-center gap-1">
        {PRIMARY_NAV.map((item) => {
          const active = isActivePath(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'focus-ring relative inline-flex h-(--control-sm) items-center rounded-md px-3 text-label transition-colors duration-(--duration-fast)',
                  active ? 'text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                  active && 'after:absolute after:inset-x-3 after:-bottom-[calc((var(--layout-header-marketing)-var(--control-sm))/2)] after:h-px after:bg-accent',
                )}
              >
                {t(item.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
