'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import type { ActionResult } from '@/lib/action-result';
import { changeMemberRoleAction, removeMemberAction } from '@/modules/organizations/actions';
import { useI18n } from '@/lib/i18n/client';

type Role = 'OWNER' | 'ADMIN' | 'MEMBER';
type Member = { id: string; role: Role; userId: string; name: string; email: string; image: string | null; joined: string };

type Props = {
  members: Member[];
  currentUserId: string;
  canChangeRoles: boolean;
  canRemove: boolean;
  actorIsOwner: boolean;
  /** False in a personal workspace, whose owner can never leave. */
  canLeave: boolean;
  roleOptions: { value: Role; label: string }[];
};

/** Controls are shown per permission for clarity; every action is re-authorized on the server. */
export function MemberList({ members, currentUserId, canChangeRoles, canRemove, actorIsOwner, canLeave, roleOptions }: Props) {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Member | null>(null);
  const [, startTransition] = useTransition();
  const labelOf = (role: Role) => roleOptions.find((r) => r.value === role)?.label ?? role;

  function run(key: string, fn: () => Promise<ActionResult>, after?: () => void) {
    setError(null);
    setBusy(key);
    startTransition(async () => {
      try {
        const result = await fn();
        if (!result.ok) setError(result.error);
        else {
          toast.success(result.message ?? t('Done.'));
          after?.();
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
        {members.map((m) => {
          const self = m.userId === currentUserId;
          const removable = self ? canLeave : (canRemove && (actorIsOwner || m.role === 'MEMBER'));
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <Avatar name={m.name} src={m.image} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-label text-fg">
                  <span className="truncate">{m.name}</span>
                  {self ? <Badge tone="outline" size="sm">{t('You')}</Badge> : null}
                </p>
                <p className="truncate text-caption text-fg-muted">
                  {m.email} · {t('joined {date}', { date: m.joined })}
                </p>
              </div>
              {canChangeRoles && !self ? (
                <Select value={m.role} disabled={busy === m.id} onValueChange={(role) => run(m.id, () => changeMemberRoleAction({ memberId: m.id, role }))}>
                  <SelectTrigger className="w-28" aria-label={t('Role of {name}', { name: m.name })}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((r) => (
                      <SelectItem key={r.value} value={r.value}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Badge size="md">{labelOf(m.role)}</Badge>
              )}
              {removable ? (
                <Button size="sm" variant="ghost" onClick={() => setConfirm(m)}>
                  {self ? t('Leave') : t('Remove')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <Dialog open={confirm !== null} onOpenChange={(open) => (open ? null : setConfirm(null))}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{confirm?.userId === currentUserId ? t('Leave this organization?') : t('Remove {name}?', { name: confirm?.name ?? '' })}</DialogTitle>
            <DialogDescription>
              {confirm?.userId === currentUserId
                ? t('You lose access to its projects immediately. An owner or admin must invite you again to return.')
                : t('They lose access to this organization and its projects immediately.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setConfirm(null)}>{t('Cancel')}</Button>
            <Button
              variant="danger"
              loading={busy === 'remove'}
              onClick={() => {
                const target = confirm;
                if (target) run('remove', () => removeMemberAction(target.id), () => setConfirm(null));
              }}
            >
              {confirm?.userId === currentUserId ? t('Leave') : t('Remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
