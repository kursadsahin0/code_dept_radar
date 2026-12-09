import { FolderGit2, GitBranch, Plus, SearchX } from 'lucide-react';
import Link from 'next/link';

import { RunStatusBadge } from '@/components/analysis/status';
import { PageHeader } from '@/components/app/page-header';
import { SyncStatusBadge } from '@/components/projects/sync-status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getI18n } from '@/lib/i18n/server';
import { PROJECT_SORTS, REPOSITORY_FILTERS, STATUS_FILTERS } from '@/modules/projects/schemas';
import { countProjects, listProjects } from '@/modules/projects/service';
import { getAppContext } from '@/server/auth/session';
import { ProjectRowMenu } from '@/components/projects/project-row-menu';
import { can } from '@/server/authz/permissions';
import { ProjectToolbar } from './project-toolbar';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Projects') };
}

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = {
    query: typeof params.q === 'string' ? params.q.trim().slice(0, 80) : '',
    sort: oneOf(PROJECT_SORTS, params.sort, 'created'),
    repository: oneOf(REPOSITORY_FILTERS, params.repo, 'all'),
    status: oneOf(STATUS_FILTERS, params.status, 'active'),
  };
  const ctx = await getAppContext();
  const { t, f } = await getI18n();
  const [projects, counts] = await Promise.all([listProjects(ctx.tenant, { ...filters, query: filters.query || undefined }), countProjects(ctx.tenant)]);
  const canDelete = can(ctx.tenant.role, 'project:delete');
  const filtered = Boolean(filters.query) || filters.repository !== 'all' || filters.status !== 'active';
  const newProject = (
    <Button asChild variant="primary">
      <Link href="/projects/new">
        <Plus /> {t('New project')}
      </Link>
    </Button>
  );

  return (
    <>
      <PageHeader title={t('Projects')} description={t('Each project links one repository of {organization} and keeps its analysis settings.', { organization: ctx.organization.name })} actions={newProject} />

      {counts.active + counts.archived === 0 ? (
        <Card>
          <EmptyState
            size="page"
            icon={<FolderGit2 />}
            title={t('No projects yet')}
            description={t('Create the first project in {organization} and link a GitHub repository to it. You can also link the repository later.', { organization: ctx.organization.name })}
            actions={newProject}
          />
        </Card>
      ) : (
        <>
          <ProjectToolbar {...filters} />
          <Card className="overflow-hidden">
            {projects.length === 0 ? (
              <EmptyState
                icon={<SearchX />}
                title={filters.status === 'archived' && !filters.query && filters.repository === 'all' ? t('No archived projects') : t('No matching projects')}
                description={filters.query ? t('Nothing matches “{query}”.', { query: filters.query }) : t('No project matches the selected filters.')}
                actions={
                  filtered ? (
                    <Button asChild size="sm">
                      <Link href="/projects">{t('Clear filters')}</Link>
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <Table label={t('Projects')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Project')}</TableHead>
                      <TableHead>{t('Repository')}</TableHead>
                      <TableHead>{t('Language')}</TableHead>
                      <TableHead>{t('Last sync')}</TableHead>
                      <TableHead>{t('Latest analysis')}</TableHead>
                      <TableHead>{t('Status')}</TableHead>
                      <TableHead>{t('Created')}</TableHead>
                      <TableHead>
                        <span className="sr-only">{t('Actions')}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {projects.map((p) => {
                      const analysis = p.analyses[0];
                      return (
                        <TableRow key={p.id}>
                          <TableCell>
                            <div className="flex max-w-xs min-w-40 flex-col py-1">
                              <Link href={`/projects/${p.id}`} className="focus-ring w-fit max-w-full truncate rounded-xs text-label text-fg hover:underline">
                                {p.name}
                              </Link>
                              {p.description ? <span className="truncate text-caption text-fg-muted">{p.description}</span> : null}
                            </div>
                          </TableCell>
                          <TableCell>
                            {p.repository ? (
                              <div className="flex flex-col gap-0.5">
                                <a href={p.repository.url} target="_blank" rel="noreferrer noopener" className="focus-ring w-fit rounded-xs font-mono text-caption text-accent-text hover:underline">
                                  {p.repository.fullName}
                                </a>
                                {/* The default branch is known only for repositories verified with GitHub. */}
                                {p.repository.connectionId || p.repository.accessRevokedAt ? (
                                  <span className="inline-flex items-center gap-1 text-caption text-fg-subtle">
                                    <GitBranch className="size-3" aria-hidden />
                                    {p.repository.defaultBranch}
                                  </span>
                                ) : null}
                              </div>
                            ) : (
                              <Badge tone="outline" size="sm">{t('Not linked')}</Badge>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-fg-muted">{p.repository?.primaryLanguage ?? '—'}</TableCell>
                          <TableCell className="whitespace-nowrap">
                            {p.repository ? (
                              <div className="flex flex-col gap-1">
                                <SyncStatusBadge status={p.repository.syncStatus} revoked={Boolean(p.repository.accessRevokedAt)} connected={Boolean(p.repository.connectionId) || Boolean(p.repository.accessRevokedAt)} />
                                {p.repository.lastSyncedAt ? <span className="text-caption text-fg-subtle">{f.formatRelative(p.repository.lastSyncedAt)}</span> : null}
                              </div>
                            ) : (
                              <span className="text-fg-subtle">—</span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {analysis ? (
                              <div className="flex flex-col gap-0.5">
                                <RunStatusBadge status={analysis.status} />
                                <span className="text-caption text-fg-subtle">#{analysis.number} · {f.formatRelative(analysis.queuedAt)}</span>
                              </div>
                            ) : (
                              <span className="text-caption text-fg-subtle">{t('No analysis yet')}</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {p.status === 'ARCHIVED' ? <Badge tone="outline" size="sm">{t('Archived')}</Badge> : <Badge tone="success" size="sm" dot>{t('Active')}</Badge>}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-fg-muted">
                            {f.formatDate(p.createdAt)}
                            {p.createdBy ? <span className="text-fg-subtle"> · {p.createdBy.name}</span> : null}
                          </TableCell>
                          <TableCell align="right">
                            <ProjectRowMenu projectId={p.id} projectName={p.name} canDelete={canDelete} />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </>
            )}
          </Card>
          <p className="mt-3 text-caption text-fg-subtle">
            {t('{active} active · {archived} archived', { active: f.formatInteger(counts.active), archived: f.formatInteger(counts.archived) })}
          </p>
        </>
      )}
    </>
  );
}
