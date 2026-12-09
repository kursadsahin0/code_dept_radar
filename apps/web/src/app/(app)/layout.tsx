import type { ReactNode } from 'react';

import { AppBreadcrumbs } from '@/components/app/app-breadcrumbs';
import { CommandSearch } from '@/components/app/command-search';
import { MobileSidebar } from '@/components/app/mobile-sidebar';
import { NotificationsMenu } from '@/components/app/notifications-menu';
import { OrgSwitcher } from '@/components/app/org-switcher';
import { SidebarNav } from '@/components/app/sidebar-nav';
import { UserMenu } from '@/components/app/user-menu';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Logo } from '@/components/marketing/logo';
import { listNotifications } from '@/modules/notifications/service';
import { getAppContext } from '@/server/auth/session';
import { getI18n } from '@/lib/i18n/server';
import { LanguageSwitcher } from '@/components/layout/language-switcher';

export const metadata = { robots: { index: false, follow: false } };

/** Authenticated shell. `getAppContext` validates the session against the database and resolves the active organization. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { t } = await getI18n();
  const ctx = await getAppContext();
  const notifications = await listNotifications(ctx.tenant);
  const current = { ...ctx.organization, role: ctx.role };

  const sidebarHeader = (
    <>
      <Logo className="px-1" />
      <OrgSwitcher current={current} organizations={ctx.organizations} />
    </>
  );

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="focus-ring sr-only z-50 rounded-md bg-surface-elevated px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        {t('Skip to content')}
      </a>
      <aside className="sticky top-3 m-3 mr-0 hidden h-[calc(100dvh-1.5rem)] w-(--layout-sidebar) shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-linear-to-b from-surface-elevated to-surface shadow-card lg:flex">
        <div className="flex flex-col gap-3 border-b border-border-subtle p-3">{sidebarHeader}</div>
        <SidebarNav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-(--layout-header) items-center gap-2 bg-bg/85 px-(--layout-gutter) backdrop-blur lg:h-16">
          <MobileSidebar header={sidebarHeader} />
          <AppBreadcrumbs organizationName={ctx.organization.name} />
          <div className="ml-auto flex items-center gap-1.5">
            <div className="md:w-56">
              <CommandSearch />
            </div>
            <NotificationsMenu items={notifications.items} unread={notifications.unread} />
            <LanguageSwitcher />
            <ThemeToggle />
            <UserMenu user={ctx.user} />
          </div>
        </header>
        <main id="main" className="flex-1 px-(--layout-gutter) py-6 lg:py-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
