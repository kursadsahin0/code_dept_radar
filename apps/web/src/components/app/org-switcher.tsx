'use client';

import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { createOrganizationAction, switchOrganizationAction } from '@/modules/organizations/actions';
import { useI18n } from '@/lib/i18n/client';
import { ROLE_LABEL } from '@/server/authz/permissions';

type Org = { id: string; name: string; kind: 'PERSONAL' | 'TEAM'; role: 'OWNER' | 'ADMIN' | 'MEMBER' };

export function OrgSwitcher({ current, organizations }: { current: Org; organizations: Org[] }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [pending, startTransition] = useTransition();
  const [createOpen, setCreateOpen] = useState(false);

  function switchTo(id: string) {
    if (id === current.id) return;
    startTransition(async () => {
      const result = await switchOrganizationAction(id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={pending}
            className="focus-ring flex h-10 w-full min-w-0 items-center gap-2.5 rounded-md border border-border bg-surface-elevated px-2 text-left shadow-xs transition-colors hover:border-border-strong disabled:opacity-60"
            aria-label={t('Organization: {name}. Switch organization', { name: current.name })}
          >
            <Avatar name={current.name} shape="square" size="md" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-label text-fg">{current.name}</span>
              <span className="truncate text-micro text-fg-subtle">{current.kind === 'PERSONAL' ? t('Personal') : t('Team')} · {t(ROLE_LABEL[current.role]).toLocaleLowerCase(locale)}</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-(--radix-dropdown-menu-trigger-width) min-w-60">
          <DropdownMenuLabel>{t('Organizations')}</DropdownMenuLabel>
          {organizations.map((org) => (
            <DropdownMenuItem key={org.id} onSelect={() => switchTo(org.id)}>
              <Avatar name={org.name} shape="square" size="sm" />
              <span className="min-w-0 flex-1 truncate">{org.name}</span>
              {org.id === current.id ? <Check className="size-4 text-accent-text" aria-label={t('Current')} /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreateOpen(true)}>
            <Plus />
            {t('Create organization')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CreateOrganizationDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}

function CreateOrganizationDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await createOrganizationAction({ name });
        if (!result.ok) {
          if (result.fieldErrors?.name) setError(result.fieldErrors.name);
          else setFormError(result.error);
          return;
        }
        toast.success(result.message ?? t('Organization created.'));
        setName('');
        onOpenChange(false);
        router.refresh();
      } catch {
        setFormError(t('Network error. Check your connection and try again.'));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form onSubmit={onSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>{t('Create organization')}</DialogTitle>
            <DialogDescription>{t('Organizations group projects and members. You will be its owner.')}</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
            <Field label={t('Name')} error={error} required>
              {(control) => <Input {...control} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />}
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>{t('Cancel')}</Button>
            <Button type="submit" variant="primary" loading={pending}>
              {t('Create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
