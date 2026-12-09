'use client';

import { Plug } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { disconnectGitHubAction, startGitHubConnectAction } from '@/modules/github/actions';

const NETWORK_ERROR = 'Network error. Check your connection and try again.';

/** Starts the connect flow on the server (state cookie), then sends the browser to GitHub. */
export function ConnectGitHubButton({ label, primary = true }: { label: string; primary?: boolean }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [leaving, setLeaving] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
      <Button
        variant={primary ? 'primary' : 'secondary'}
        loading={pending || leaving}
        className="w-fit"
        onClick={() =>
          startTransition(async () => {
            setError(null);
            try {
              const result = await startGitHubConnectAction();
              if (!result.ok || !result.data) return setError(result.ok ? t('Something went wrong on our side. Please try again.') : result.error);
              setLeaving(true);
              window.location.assign(result.data.url);
            } catch {
              setError(t(NETWORK_ERROR));
            }
          })
        }
      >
        <Plug /> {label}
      </Button>
    </div>
  );
}

export function DisconnectGitHubButton({ connectionId, accountLogin, linkedRepositories, revoked }: { connectionId: string; accountLogin: string; linkedRepositories: number; revoked: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">{revoked ? t('Remove') : t('Disconnect')}</Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('Disconnect {account}?', { account: accountLogin })}</DialogTitle>
          <DialogDescription>
            {revoked
              ? t('The GitHub App was already uninstalled on GitHub. This removes the connection from this organization.')
              : t('The GitHub App is uninstalled from {account} and every access token is revoked. This cannot be undone here; connect again to restore access.', { account: accountLogin })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3">
          {linkedRepositories > 0 ? (
            <FormAlert tone="warning">
              {t('{count} linked repositories stay on their projects, marked as no longer accessible.', { count: linkedRepositories })}
            </FormAlert>
          ) : null}
          {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => setOpen(false)}>{t('Cancel')}</Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const result = await disconnectGitHubAction(connectionId);
                  if (!result.ok) return setError(result.error);
                  toast.success(result.message ?? t('GitHub disconnected.'));
                  setOpen(false);
                  router.replace('/settings/integrations');
                  router.refresh();
                } catch {
                  setError(t(NETWORK_ERROR));
                }
              })
            }
          >
            {revoked ? t('Remove connection') : t('Disconnect GitHub')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
