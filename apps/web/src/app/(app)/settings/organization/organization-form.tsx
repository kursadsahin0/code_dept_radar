'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { updateOrganizationAction } from '@/modules/organizations/actions';
import { useI18n } from '@/lib/i18n/client';

export function OrganizationForm({ name: initial, canEdit }: { name: string; canEdit: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await updateOrganizationAction({ name });
        if (!result.ok) {
          if (result.fieldErrors?.name) setError(result.fieldErrors.name);
          else setFormError(result.error);
          return;
        }
        toast.success(result.message ?? t('Organization updated.'));
        router.refresh();
      } catch {
        setFormError(t('Network error. Check your connection and try again.'));
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
      <div className="flex items-end gap-2">
        <Field label={t('Name')} error={error} description={canEdit ? undefined : t('Only owners and admins can rename the organization.')} className="flex-1">
          {(control) => <Input {...control} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} readOnly={!canEdit} disabled={!canEdit} />}
        </Field>
        {canEdit ? (
          <Button type="submit" variant="primary" loading={pending} disabled={name.trim() === initial || name.trim().length < 2}>
            {t('Save')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
