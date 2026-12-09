'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { GoogleMark } from '@/components/auth/google-mark';
import { GoogleSignInCancelled, getGoogleIdToken } from '@/lib/firebase-client';
import { useI18n } from '@/lib/i18n/client';

/** Google sign-in only: Firebase Auth issues the ID token, the server verifies it and starts the session. */
export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const [formError, setFormError] = useState<{ title: string; body?: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onGoogle() {
    setFormError(null);
    setPending(true);
    try {
      const idToken = await getGoogleIdToken();
      const response = await fetch('/api/auth/firebase/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setFormError({ title: t('Could not sign in'), body: data?.error ? t(data.error) : t('Please try again.') });
        return;
      }
      router.replace(next);
      router.refresh();
    } catch (error) {
      if (error instanceof GoogleSignInCancelled) return;
      setFormError({ title: t('Could not sign in'), body: t('Check your connection and try again.') });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {formError ? <FormAlert tone="danger" title={formError.title}>{formError.body}</FormAlert> : null}
      <Button type="button" variant="secondary" size="lg" loading={pending} onClick={onGoogle} className="gap-3">
        {pending ? null : <GoogleMark className="size-5" />}
        {t('Continue with Google')}
      </Button>
    </div>
  );
}
