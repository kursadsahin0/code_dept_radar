import { Building2, ExternalLink, FolderGit2, User } from 'lucide-react';

import { FormAlert } from '@/components/auth/form-parts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getI18n } from '@/lib/i18n/server';
import { getIntegrationOverview } from '@/modules/github/service';
import { getAppContext } from '@/server/auth/session';
import { ConnectGitHubButton, DisconnectGitHubButton } from './github-actions';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Integrations') };
}

/** Outcome of the GitHub callback (`?github=`), set by /api/integrations/github/callback. */
const CALLBACK_NOTICE = {
  connected: { tone: 'success', title: 'GitHub connected', body: 'Repositories of the connected account can now be linked to projects.' },
  requested: { tone: 'info', title: 'Installation requested', body: 'An owner of the GitHub organization must approve the installation. Connect again once it is approved.' },
  cancelled: { tone: 'info', title: 'GitHub was not connected', body: 'The authorization was cancelled on GitHub.' },
  state: { tone: 'danger', title: 'GitHub could not be connected', body: 'The request could not be verified or has expired. Start again from this page, in the same browser.' },
  invalid: { tone: 'danger', title: 'GitHub could not be connected', body: 'GitHub did not return the expected information. Start again from this page.' },
  forbidden: { tone: 'danger', title: 'GitHub could not be connected', body: 'Your GitHub account does not have access to that installation, or your role here cannot manage integrations.' },
  conflict: { tone: 'danger', title: 'GitHub could not be connected', body: 'This GitHub installation is already connected to another organization.' },
  unavailable: { tone: 'danger', title: 'GitHub could not be connected', body: 'GitHub could not be reached or the integration is not fully configured. Try again later.' },
  error: { tone: 'danger', title: 'GitHub could not be connected', body: 'Something went wrong on our side. Please try again.' },
} as const;

const STATUS = {
  ACTIVE: { tone: 'success', label: 'Connected' },
  SUSPENDED: { tone: 'warning', label: 'Suspended on GitHub' },
  REVOKED: { tone: 'danger', label: 'Uninstalled on GitHub' },
} as const;

export default async function IntegrationsSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const ctx = await getAppContext();
  const { t, f } = await getI18n();
  const { configured, canManage, connections } = await getIntegrationOverview(ctx.tenant);
  const outcome = typeof params.github === 'string' && params.github in CALLBACK_NOTICE ? CALLBACK_NOTICE[params.github as keyof typeof CALLBACK_NOTICE] : null;

  return (
    <>
      {outcome ? (
        <FormAlert tone={outcome.tone} title={t(outcome.title)}>
          {t(outcome.body)}
        </FormAlert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md border border-border bg-surface-elevated text-fg" aria-hidden>
              <FolderGit2 className="size-4" />
            </span>
            <CardTitle>GitHub</CardTitle>
            {connections.length === 0 ? <Badge tone="outline" size="sm">{configured ? t('Not connected') : t('Not configured')}</Badge> : null}
          </div>
          <CardDescription>
            {t('Connects through a GitHub App with read-only access to repository metadata and contents. It is separate from how you sign in, and {organization} can connect more than one GitHub account.', { organization: ctx.organization.name })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 pb-4">
          {!configured ? (
            <FormAlert tone="info" title={t('GitHub integration is not configured')}>
              {t('This deployment has no GitHub App settings yet. An administrator must create a GitHub App and set its environment variables (see docs/GITHUB_INTEGRATION.md). Until then no GitHub account can be connected.')}
            </FormAlert>
          ) : null}

          {connections.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border-subtle rounded-md border border-border">
              {connections.map((connection) => {
                const status = STATUS[connection.status];
                const manageUrl =
                  connection.accountType === 'Organization'
                    ? `https://github.com/organizations/${encodeURIComponent(connection.accountLogin)}/settings/installations/${connection.installationId}`
                    : `https://github.com/settings/installations/${connection.installationId}`;
                return (
                  <li key={connection.id} className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-elevated text-fg-muted" aria-hidden>
                          {connection.accountType === 'Organization' ? <Building2 className="size-4" /> : <User className="size-4" />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-mono text-label text-fg">{connection.accountLogin}</p>
                          <p className="text-caption text-fg-subtle">{connection.accountType === 'Organization' ? t('GitHub organization') : t('GitHub user account')}</p>
                        </div>
                      </div>
                      <Badge tone={status.tone} size="sm" dot>
                        {t(status.label)}
                      </Badge>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                      {[
                        [t('Connected'), f.formatDate(connection.createdAt)],
                        [t('Connected by'), connection.connectedBy?.name ?? '—'],
                        [t('Repository access'), connection.repositorySelection === 'all' ? t('All repositories') : t('Selected repositories')],
                        [t('Linked to projects'), f.formatInteger(connection.linkedRepositories)],
                      ].map(([term, value]) => (
                        <div key={String(term)} className="flex min-w-0 flex-col gap-1">
                          <dt className="text-caption text-fg-subtle">{term}</dt>
                          <dd className="truncate text-label text-fg">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {connection.status === 'SUSPENDED' ? (
                      <p className="text-caption text-warning-text">{t('The installation is suspended on GitHub. Repositories cannot be read until it is unsuspended there.')}</p>
                    ) : connection.status === 'REVOKED' ? (
                      <p className="text-caption text-danger-text">{t('The GitHub App was uninstalled on GitHub. Remove this connection, then connect again to restore access.')}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-3">
                      {connection.status !== 'REVOKED' ? (
                        <a href={manageUrl} target="_blank" rel="noreferrer noopener" className="focus-ring inline-flex items-center gap-1 rounded-xs text-label text-accent-text hover:underline">
                          {t('Manage repository access on GitHub')} <ExternalLink className="size-3.5" aria-hidden />
                        </a>
                      ) : null}
                      {canManage ? (
                        <div className="ml-auto">
                          <DisconnectGitHubButton connectionId={connection.id} accountLogin={connection.accountLogin} linkedRepositories={connection.linkedRepositories} revoked={connection.status === 'REVOKED'} />
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {configured ? (
            canManage ? (
              <div className="flex flex-col gap-2">
                <ConnectGitHubButton label={connections.length ? t('Connect another account') : t('Connect GitHub')} primary={connections.length === 0} />
                <p className="text-caption text-fg-subtle">
                  {t('You are sent to GitHub to install the app and choose which repositories it may read. Only repository metadata is stored here; access tokens are encrypted and never sent to the browser.')}
                </p>
              </div>
            ) : (
              <p className="text-caption text-fg-subtle">{t('Only owners and admins can connect or disconnect GitHub.')}</p>
            )
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}
