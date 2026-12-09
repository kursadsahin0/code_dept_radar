'use client';

import { Link2, RefreshCw, Unlink } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { RepositoryPicker, type PickedRepository, type PickerConnection } from '@/components/projects/repository-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { linkRepositoryAction, syncRepositoryAction, unlinkRepositoryAction } from '@/modules/projects/actions';

const NETWORK_ERROR = 'Network error. Check your connection and try again.';

/** Refreshes repository metadata. A failure is shown here and stays on the page as the FAILED status. */
export function SyncRepositoryButton({ projectId, retry = false }: { projectId: string; retry?: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            const result = await syncRepositoryAction(projectId);
            if (result.ok) toast.success(result.message ?? t('Repository synchronized.'));
            else toast.error(result.error);
          } catch {
            toast.error(t(NETWORK_ERROR));
          }
          router.refresh();
        })
      }
    >
      <RefreshCw /> {pending ? t('Synchronizing…') : retry ? t('Retry sync') : t('Sync now')}
    </Button>
  );
}

/** Picks a repository from a GitHub connection and links it to the project (replacing the current one). */
export function LinkRepositoryDialog({ projectId, connections, replacing }: { projectId: string; connections: PickerConnection[]; replacing: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<PickedRepository | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setPicked(null);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant={replacing ? 'secondary' : 'primary'}>
          <Link2 /> {replacing ? t('Change repository') : t('Link repository')}
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{replacing ? t('Change repository') : t('Link repository')}</DialogTitle>
          <DialogDescription>
            {replacing
              ? t('The selected repository replaces the current one. A repository can be linked to one project only.')
              : t('Pick a repository the GitHub connection can read. A repository can be linked to one project only.')}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
          {open ? <RepositoryPicker connections={connections} value={picked} onChange={setPicked} currentProjectId={projectId} /> : null}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => setOpen(false)}>{t('Cancel')}</Button>
          <Button
            variant="primary"
            loading={pending}
            disabled={!picked}
            onClick={() =>
              startTransition(async () => {
                if (!picked) return;
                setError(null);
                try {
                  const result = await linkRepositoryAction(projectId, { connectionId: picked.connectionId, repositoryId: picked.repositoryId });
                  if (!result.ok) return setError(result.fieldErrors?.repository ?? result.error);
                  toast.success(result.message ?? t('Repository linked.'));
                  setOpen(false);
                  setPicked(null);
                  router.refresh();
                } catch {
                  setError(t(NETWORK_ERROR));
                }
              })
            }
          >
            {picked ? t('Link {repository}', { repository: picked.fullName }) : t('Link repository')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UnlinkRepositoryButton({ projectId, fullName }: { projectId: string; fullName: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost">
          <Unlink /> {t('Unlink')}
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('Unlink {repository}?', { repository: fullName })}</DialogTitle>
          <DialogDescription>
            {t('The project keeps its settings and history but no longer points at this repository. Access on GitHub is not changed; revoke it under Settings → Integrations.')}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <DialogBody>
            <FormAlert tone="danger">{error}</FormAlert>
          </DialogBody>
        ) : null}
        <DialogFooter>
          <Button onClick={() => setOpen(false)}>{t('Cancel')}</Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const result = await unlinkRepositoryAction(projectId);
                  if (!result.ok) return setError(result.error);
                  toast.success(result.message ?? t('Repository unlinked.'));
                  setOpen(false);
                  router.refresh();
                } catch {
                  setError(t(NETWORK_ERROR));
                }
              })
            }
          >
            {t('Unlink repository')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
