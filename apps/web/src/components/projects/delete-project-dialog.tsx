'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { deleteProjectAction } from '@/modules/projects/actions';

/**
 * Confirmation for permanently deleting a project. The server re-checks the permission; this
 * dialog only asks. After deletion the user goes to `redirectTo`, or the current page refreshes.
 */
export function DeleteProjectDialog({
  projectId,
  name,
  open,
  onOpenChange,
  redirectTo,
}: {
  projectId: string;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  redirectTo?: string | undefined;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('Delete {name}?', { name })}</DialogTitle>
          <DialogDescription>{t('The project and its analyses are permanently deleted. This cannot be undone.')}</DialogDescription>
        </DialogHeader>
        {error ? (
          <DialogBody>
            <FormAlert tone="danger">{error}</FormAlert>
          </DialogBody>
        ) : null}
        <DialogFooter>
          <Button disabled={pending} onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const result = await deleteProjectAction(projectId);
                  if (!result.ok) return setError(result.error);
                  toast.success(result.message ?? t('Project deleted.'));
                  onOpenChange(false);
                  if (redirectTo) router.replace(redirectTo);
                  router.refresh();
                } catch {
                  setError(t('Network error. Check your connection and try again.'));
                }
              })
            }
          >
            {t('Delete project')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
