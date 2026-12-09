'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { acceptInvitationAction } from '@/modules/organizations/actions';
import { useI18n } from '@/lib/i18n/client';

export function AcceptInvitation({ token }: { token: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-col gap-4">
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
      <Button
        variant="primary"
        size="lg"
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            try {
              const result = await acceptInvitationAction(token);
              if (!result.ok) return setError(result.error);
              router.replace('/dashboard');
              router.refresh();
            } catch {
              setError(t('Network error. Check your connection and try again.'));
            }
          })
        }
      >
        {t('Accept invitation')}
      </Button>
    </div>
  );
}
