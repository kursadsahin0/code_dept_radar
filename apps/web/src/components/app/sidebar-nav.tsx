'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';
import { isActive, NAV_GROUPS, SETTINGS_ITEM, type NavItem } from './nav';
import { useI18n } from '@/lib/i18n/client';

function NavLink({ item, pathname, onNavigate }: { item: NavItem; pathname: string; onNavigate?: (() => void) | undefined }) {
  const { t } = useI18n();
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      {...(onNavigate ? { onClick: onNavigate } : {})}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'focus-ring group relative flex h-(--control-md) items-center gap-2.5 rounded-md px-2.5 text-label transition-colors duration-(--duration-fast)',
        active ? 'bg-surface-active text-fg shadow-card' : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
      )}
    >
      <Icon className={cn('size-4 shrink-0', active ? 'text-accent-text' : 'text-fg-subtle group-hover:text-fg-muted')} aria-hidden />
      <span className="truncate">{t(item.label)}</span>
    </Link>
  );
}

/** Grouped primary navigation (used by the desktop sidebar and the mobile drawer). */
export function SidebarNav({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const { t } = useI18n();
  const pathname = usePathname();
  return (
    <nav aria-label={t('Primary')} className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <p className="px-2.5 pb-1 text-micro text-fg-subtle uppercase">{t(group.label)}</p>
          {group.items.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
          ))}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-border-subtle pt-3">
        <NavLink item={SETTINGS_ITEM} pathname={pathname} onNavigate={onNavigate} />
      </div>
    </nav>
  );
}
