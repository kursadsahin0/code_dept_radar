'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { revokeInvitationAction } from '@/modules/organizations/actions';
import { useI18n } from '@/lib/i18n/client';

type Invitation = { id: string; email: string; role: string; expires: string };

export function InvitationList({ invitations }: { invitations: Invitation[] }) {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  if (invitations.length === 0) return <p className="border-t border-border-subtle pt-4 text-label text-fg-muted">{t('No pending invitations.')}</p>;

  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle pt-4">
      <p className="text-label text-fg">{t('Pending')}</p>
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
      <ul className="flex flex-col divide-y divide-border-subtle">
        {invitations.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-label text-fg">{i.email}</p>
              <p className="text-caption text-fg-muted">{t('Expires {date}', { date: i.expires })}</p>
            </div>
            <Badge size="sm">{i.role}</Badge>
            <Button
              size="sm"
              variant="ghost"
              loading={busy === i.id}
              onClick={() => {
                setError(null);
                setBusy(i.id);
                startTransition(async () => {
                  try {
                    const result = await revokeInvitationAction(i.id);
                    if (!result.ok) setError(result.error);
                    else {
                      toast.success(result.message ?? t('Invitation revoked.'));
                      router.refresh();
                    }
                  } catch {
                    setError(t('Network error. Check your connection and try again.'));
                  } finally {
                    setBusy(null);
                  }
                });
              }}
            >
              {t('Revoke')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
