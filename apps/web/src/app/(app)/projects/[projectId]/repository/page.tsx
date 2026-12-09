import { FolderGit2, Globe, Lock } from 'lucide-react';
import Link from 'next/link';

import { FormAlert } from '@/components/auth/form-parts';
import { PROVIDER_LABEL, VISIBILITY_LABEL } from '@/components/projects/meta';
import { SyncStatusBadge } from '@/components/projects/sync-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { isSyncErrorCode, SYNC_ERROR_MESSAGE } from '@/modules/github/errors';
import { getIntegrationOverview, listActiveConnections } from '@/modules/github/service';
import { can } from '@/server/authz/permissions';
import { loadProject } from '../load';
import { LinkRepositoryDialog, SyncRepositoryButton, UnlinkRepositoryButton } from './repository-actions';

export default async function ProjectRepositoryPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject((await params).projectId);
  const { t, f } = await getI18n();
  const [connections, integration] = await Promise.all([listActiveConnections(ctx.tenant), getIntegrationOverview(ctx.tenant)]);
  const pickerConnections = connections.map((c) => ({ id: c.id, accountLogin: c.accountLogin }));
  const canEdit = can(ctx.role, 'project:update');
  const repository = project.repository;

  const connectHint = !integration.configured
    ? t('The GitHub integration is not configured on this deployment yet, so repositories cannot be listed.')
    : integration.canManage
      ? t('Connect a GitHub account under Settings → Integrations to pick from its repositories.')
      : t('Ask an owner or admin of this organization to connect GitHub.');
  const integrationsLink =
    integration.configured && integration.canManage ? (
      <Button asChild>
        <Link href="/settings/integrations">{t('Open integrations')}</Link>
      </Button>
    ) : undefined;

  if (!repository) {
    return (
      <Card>
        <EmptyState
          size="page"
          icon={<FolderGit2 />}
          title={t('No repository linked')}
          description={connections.length ? t('Link a GitHub repository so its metadata is kept in sync with this project.') : connectHint}
          actions={canEdit && connections.length ? <LinkRepositoryDialog projectId={project.id} connections={pickerConnections} replacing={false} /> : integrationsLink}
        />
      </Card>
    );
  }

  const revoked = Boolean(repository.accessRevokedAt);
  const connected = Boolean(repository.connectionId);
  const syncError = repository.syncStatus === 'FAILED' && isSyncErrorCode(repository.syncError) ? t(SYNC_ERROR_MESSAGE[repository.syncError]) : null;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {revoked ? (
        <FormAlert tone="warning" title={t('Access to this repository was revoked')}>
          {t('The GitHub App was removed or no longer includes this repository. The metadata below is the last known state. Reconnect GitHub and link the repository again to resume.')}
        </FormAlert>
      ) : !connected ? (
        <FormAlert tone="info" title={t('Reference only')}>
          {t('This repository was added by URL. It is not verified with GitHub and cannot be synchronized.')} {connections.length ? t('Link it from a GitHub connection to verify it.') : connectHint}
        </FormAlert>
      ) : syncError ? (
        <FormAlert tone="danger" title={t('The last synchronization failed')}>
          {syncError}
        </FormAlert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('Repository')}</CardTitle>
          <CardDescription>
            {connected || revoked ? t('Metadata from GitHub. Source code is not downloaded or analyzed here.') : t('A reference entered as a URL. Nothing here was read from GitHub.')}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 pb-4">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-label sm:grid-cols-[10rem_1fr]">
            <dt className="text-fg-muted">{t('Name')}</dt>
            <dd className="min-w-0">
              <a href={repository.url} target="_blank" rel="noreferrer noopener" className="focus-ring rounded-xs font-mono break-all text-accent-text hover:underline">
                {repository.fullName}
              </a>
            </dd>
            <dt className="text-fg-muted">{t('Provider')}</dt>
            <dd className="text-fg">{PROVIDER_LABEL[repository.provider]}</dd>
            <dt className="text-fg-muted">{t('Description')}</dt>
            <dd className="text-fg">{repository.description ?? '—'}</dd>
            <dt className="text-fg-muted">{t('Default branch')}</dt>
            <dd className="font-mono text-fg">{connected || revoked ? repository.defaultBranch : '—'}</dd>
            <dt className="text-fg-muted">{t('Visibility')}</dt>
            <dd>
              {connected || revoked ? (
                <Badge tone="outline" size="sm">
                  {repository.visibility === 'PUBLIC' ? <Globe /> : <Lock />}
                  {t(VISIBILITY_LABEL[repository.visibility])}
                </Badge>
              ) : (
                <span className="text-fg-subtle">{t('Unknown')}</span>
              )}
            </dd>
            <dt className="text-fg-muted">{t('Primary language')}</dt>
            <dd className="text-fg">{repository.primaryLanguage ?? '—'}</dd>
            <dt className="text-fg-muted">{t('Sync status')}</dt>
            <dd>
              <SyncStatusBadge status={repository.syncStatus} revoked={revoked} connected={connected || revoked} />
            </dd>
            <dt className="text-fg-muted">{t('Last synced')}</dt>
            <dd className="text-fg">{repository.lastSyncedAt ? `${f.formatDateTime(repository.lastSyncedAt)} · ${f.formatRelative(repository.lastSyncedAt)}` : t('Never')}</dd>
          </dl>

          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
              {connected && !revoked ? <SyncRepositoryButton projectId={project.id} retry={repository.syncStatus === 'FAILED'} /> : null}
              {connections.length ? <LinkRepositoryDialog projectId={project.id} connections={pickerConnections} replacing /> : integrationsLink}
              <UnlinkRepositoryButton projectId={project.id} fullName={repository.fullName} />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
