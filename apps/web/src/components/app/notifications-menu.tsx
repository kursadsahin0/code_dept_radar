'use client';

import { Bell, BellOff } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { markAllNotificationsReadAction } from '@/modules/notifications/actions';
import { useI18n } from '@/lib/i18n/client';

export type NotificationItem = { id: string; title: string; body: string | null; href: string | null; readAt: Date | null; createdAt: Date };

export function NotificationsMenu({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const router = useRouter();
  const { t, f } = useI18n();
  const [pending, startTransition] = useTransition();

  // Titles are stored in English; the one with a variable part is matched by pattern.
  const title = (text: string) => {
    const joined = /^(.+) joined the organization$/.exec(text);
    return joined ? t('{email} joined the organization', { email: joined[1] ?? '' }) : t(text);
  };

  function markAll() {
    startTransition(async () => {
      const result = await markAllNotificationsReadAction();
      if (!result.ok) toast.error(result.error);
      else router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="focus-ring relative flex size-(--control-sm) items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg"
          aria-label={unread > 0 ? t('Notifications ({count} unread)', { count: unread }) : t('Notifications')}
        >
          <Bell className="size-4" aria-hidden />
          {unread > 0 ? (
            <span className="absolute top-1 right-1 flex min-w-3.5 items-center justify-center rounded-full bg-accent-solid px-1 text-[0.5625rem] leading-3.5 font-semibold text-fg-on-accent">
              {unread > 9 ? '9+' : unread}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <p className="text-label text-fg">{t('Notifications')}</p>
          <Button variant="ghost" size="xs" onClick={markAll} loading={pending} disabled={unread === 0}>
            {t('Mark all read')}
          </Button>
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <BellOff className="size-5 text-fg-subtle" aria-hidden />
            <p className="text-label text-fg">{t('No notifications')}</p>
            <p className="text-caption text-fg-muted">{t('Invitations and workspace updates appear here.')}</p>
          </div>
        ) : (
          <ul className="max-h-96 overflow-y-auto py-1">
            {items.map((n) => {
              const content = (
                <>
                  <span aria-hidden className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-accent-solid')} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-label text-fg">{title(n.title)}</span>
                    {n.body ? <span className="text-caption text-fg-muted">{t(n.body)}</span> : null}
                    <span className="text-micro text-fg-subtle">{f.formatRelative(n.createdAt)}</span>
                  </span>
                </>
              );
              return (
                <li key={n.id}>
                  {n.href ? (
                    <Link href={n.href} className="focus-ring flex gap-2.5 px-3 py-2.5 hover:bg-surface-hover">
                      {content}
                    </Link>
                  ) : (
                    <div className="flex gap-2.5 px-3 py-2.5">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
