'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { updateProfileAction } from '@/modules/profile/actions';
import { useI18n } from '@/lib/i18n/client';

export function ProfileForm({ name: initialName, image: initialImage, email, emailBadge }: { name: string; image: string; email: string; emailBadge: ReactNode }) {
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [image, setImage] = useState(initialImage);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = name !== initialName || image !== initialImage;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await updateProfileAction({ name, image });
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          if (!result.fieldErrors) setFormError(result.error);
          return;
        }
        toast.success(result.message ?? t('Profile saved.'));
        router.refresh();
      } catch {
        setFormError(t('Network error. Check your connection and try again.'));
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
      <div className="flex items-center gap-3">
        <Avatar name={name || initialName} src={/^https:\/\//.test(image) ? image : null} size="xl" />
        <div className="min-w-0">
          <p className="truncate text-label text-fg">{name || initialName}</p>
          <p className="truncate text-caption text-fg-muted">{email}</p>
        </div>
      </div>
      <Field label={t('Name')} error={errors.name} required>
        {(control) => <Input {...control} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />}
      </Field>
      <Field label={t('Avatar URL')} error={errors.image} description={t('Optional https:// image URL. Leave empty to use your initials.')}>
        {(control) => <Input {...control} type="url" inputMode="url" value={image} onChange={(e) => setImage(e.target.value)} maxLength={500} />}
      </Field>
      <Field label={<span className="inline-flex items-center gap-2">{t('Email')} {emailBadge}</span>} description={t('Changing the email address is not available yet.')}>
        {(control) => <Input {...control} value={email} readOnly disabled />}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending} disabled={!dirty}>
          {t('Save changes')}
        </Button>
      </div>
    </form>
  );
}
