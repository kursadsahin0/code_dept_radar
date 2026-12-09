'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/ui/copy-button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { inviteMemberAction } from '@/modules/organizations/actions';
import { useI18n } from '@/lib/i18n/client';

type RoleOption = { value: string; label: string; description: string };

export function InviteForm({ roles }: { roles: RoleOption[] }) {
  const router = useRouter();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState(roles.find((r) => r.value === 'MEMBER')?.value ?? roles[0]?.value ?? 'MEMBER');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ message: string; acceptUrl: string; emailed: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    setFormError(null);
    setCreated(null);
    startTransition(async () => {
      try {
        const result = await inviteMemberAction({ email, role });
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          if (!result.fieldErrors) setFormError(result.error);
          return;
        }
        if (result.data) setCreated({ message: result.message ?? t('Invitation created.'), ...result.data });
        setEmail('');
        router.refresh();
      } catch {
        setFormError(t('Network error. Check your connection and try again.'));
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
      {created ? (
        <FormAlert tone={created.emailed ? 'success' : 'warning'} title={created.message}>
          {created.emailed ? null : (
            <span className="mt-1 flex items-center gap-1 rounded-md border border-border bg-surface-sunken py-0.5 pr-0.5 pl-2">
              <code className="min-w-0 flex-1 truncate text-caption text-fg">{created.acceptUrl}</code>
              <CopyButton value={created.acceptUrl} label="Copy invitation link" />
            </span>
          )}
        </FormAlert>
      ) : null}
      <form onSubmit={onSubmit} noValidate className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-start">
        <Field label={t('Email')} error={errors.email} required>
          {(control) => <Input {...control} type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" />}
        </Field>
        <Field label={t('Role')} error={errors.role}>
          {(control) => (
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger {...control}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Button type="submit" variant="primary" loading={pending} className="sm:mt-6.5">
          {t('Invite')}
        </Button>
      </form>
      <p className="text-caption text-fg-subtle">{roles.find((r) => r.value === role)?.description}</p>
    </div>
  );
}
