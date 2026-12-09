'use client';

import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState } from 'react';

import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Button } from '@/components/ui/button';
import { DialogOverlay } from '@/components/ui/dialog';
import { IconButton } from '@/components/ui/icon-button';
import { PRIMARY_NAV } from '@/content/navigation';
import { cn } from '@/lib/utils';
import { isActivePath } from './nav-links';
import { useI18n } from '@/lib/i18n/client';
import { LanguageSwitcher } from '@/components/layout/language-switcher';

/** Full-width sheet from the top for < lg. Focus is trapped; Esc and link clicks close it. */
export function MobileNav() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <IconButton label={t('Open menu')} icon={<Menu />} size="md" showTooltip={false} className="lg:hidden" />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogOverlay />
        <DialogPrimitive.Content
          className={cn(
            'fixed inset-x-0 top-0 z-50 flex max-h-dvh flex-col overflow-y-auto border-b border-border bg-surface-elevated shadow-dialog outline-none',
            'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
          )}
        >
          <div className="flex h-(--layout-header-marketing) items-center justify-between px-(--layout-gutter)">
            <DialogPrimitive.Title className="text-subheading text-fg">{t('Menu')}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">{t('Site navigation')}</DialogPrimitive.Description>
            <DialogPrimitive.Close asChild>
              <IconButton label={t('Close menu')} icon={<X />} size="md" showTooltip={false} />
            </DialogPrimitive.Close>
          </div>
          <nav aria-label={t('Main')} className="px-(--layout-gutter) pb-2">
            <ul className="flex flex-col">
              {PRIMARY_NAV.map((item) => {
                const active = isActivePath(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'focus-ring flex h-12 items-center rounded-md px-3 text-body-lg',
                        active ? 'bg-accent-subtle text-accent-text' : 'text-fg hover:bg-surface-hover',
                      )}
                    >
                      {t(item.label)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="flex flex-col gap-2 border-t border-border-subtle px-(--layout-gutter) py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <Button asChild variant="primary" size="lg" onClick={() => setOpen(false)}>
              <Link href="/sign-up">{t('Get Started')}</Link>
            </Button>
            <Button asChild variant="secondary" size="lg" onClick={() => setOpen(false)}>
              <Link href="/sign-in">{t('Sign In')}</Link>
            </Button>
            <div className="flex items-center justify-between pt-2 text-caption text-fg-muted">
              <span>{t('Appearance')}</span>
              <span className="flex items-center gap-1">
                <LanguageSwitcher />
                <ThemeToggle />
              </span>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
