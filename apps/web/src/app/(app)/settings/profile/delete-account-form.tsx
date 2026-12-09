'use client';

import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { deleteAccountAction } from '@/modules/profile/actions';
import { useI18n } from '@/lib/i18n/client';

export function DeleteAccountForm({ email }: { email: string }) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const matches = confirm.trim().toLowerCase() === email.toLowerCase();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!matches) return;
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await deleteAccountAction({ confirmEmail: confirm });
        // On success the action redirects to the sign-in page; only failures come back here.
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          if (!result.fieldErrors) setFormError(result.error);
        }
      } catch {
        setFormError(t('Network error. Check your connection and try again.'));
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
      <p className="text-body text-fg-muted">
        {t('Deleting your account removes your sign-in, your sessions, your personal workspace with its projects, analyses and reports, and your memberships in other workspaces. This cannot be undone.')}
      </p>
      <Field
        label={t('Type your email address to confirm')}
        description={t('Teams you own with other members must be handed over before you can delete your account.')}
        error={errors.confirmEmail}
      >
        {(control) => (
          <Input {...control} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={email} autoComplete="off" />
        )}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="danger" loading={pending} disabled={!matches}>
          {t('Delete account')}
        </Button>
      </div>
    </form>
  );
}
