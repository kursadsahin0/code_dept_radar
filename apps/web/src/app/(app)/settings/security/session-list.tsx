'use client';

import { Monitor, Smartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { revokeOtherSessionsAction, revokeSessionAction } from '@/modules/profile/actions';
import { useI18n } from '@/lib/i18n/client';
import type { T } from '@/lib/i18n/translate';

type SessionRow = { id: string; userAgent: string | null; ipAddress: string | null; createdAt: string; updatedAt: string };

function describe(userAgent: string | null, t: T): { label: string; mobile: boolean } {
  if (!userAgent) return { label: t('Unknown device'), mobile: false };
  const browser = /Edg\//.test(userAgent) ? 'Edge' : /Firefox\//.test(userAgent) ? 'Firefox' : /Chrome\//.test(userAgent) ? 'Chrome' : /Safari\//.test(userAgent) ? 'Safari' : t('Unknown browser');
  const os = /Windows/.test(userAgent) ? 'Windows' : /iPhone|iPad/.test(userAgent) ? 'iOS' : /Android/.test(userAgent) ? 'Android' : /Mac OS X/.test(userAgent) ? 'macOS' : /Linux/.test(userAgent) ? 'Linux' : t('Unknown OS');
  return { label: t('{browser} on {os}', { browser, os }), mobile: /iPhone|Android|Mobile/.test(userAgent) };
}

export function SessionList({ sessions, currentId }: { sessions: SessionRow[]; currentId: string }) {
  const router = useRouter();
  const { t, f } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const others = sessions.filter((s) => s.id !== currentId).length;

  function run(key: string, fn: () => Promise<{ ok: true; message?: string | undefined } | { ok: false; error: string }>) {
    setError(null);
    setBusy(key);
    startTransition(async () => {
      try {
        const result = await fn();
        if (!result.ok) setError(result.error);
        else {
          toast.success(result.message ?? t('Done.'));
          router.refresh();
        }
      } catch {
        setError(t('Network error. Check your connection and try again.'));
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
      <ul className="flex flex-col divide-y divide-border-subtle">
        {sessions.map((s) => {
          const { label, mobile } = describe(s.userAgent, t);
          const Icon = mobile ? Smartphone : Monitor;
          const current = s.id === currentId;
          return (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-label text-fg">
                  <span className="truncate">{label}</span>
                  {current ? <Badge tone="accent" size="sm">{t('This device')}</Badge> : null}
                </p>
                <p className="truncate text-caption text-fg-muted">
                  {s.ipAddress ? `${s.ipAddress} · ` : ''}
                  {t('Signed in {date} · active {when}', { date: f.formatDate(s.createdAt), when: f.formatRelative(s.updatedAt) })}
                </p>
              </div>
              {current ? null : (
                <Button size="sm" loading={busy === s.id} onClick={() => run(s.id, () => revokeSessionAction(s.id))}>
                  {t('Sign out')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {others > 0 ? (
        <div className="flex justify-end">
          <Button size="sm" loading={busy === 'all'} onClick={() => run('all', () => revokeOtherSessionsAction())}>
            {t('Sign out all other sessions')}
          </Button>
        </div>
      ) : (
        <p className="text-caption text-fg-subtle">{t('No other active sessions.')}</p>
      )}
    </div>
  );
}
