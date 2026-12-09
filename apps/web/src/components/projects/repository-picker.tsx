'use client';

import { ChevronLeft, ChevronRight, ExternalLink, FolderGit2, GitBranch, Globe, Lock, SearchX } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/state';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { listGitHubRepositoriesAction, type RepositoryPage } from '@/modules/github/actions';
import { VISIBILITY_LABEL } from './meta';

export type PickerConnection = { id: string; accountLogin: string };
export type PickedRepository = { connectionId: string; repositoryId: string; fullName: string; defaultBranch: string };

type Props = {
  connections: PickerConnection[];
  value: PickedRepository | null;
  onChange: (value: PickedRepository | null) => void;
  /** Repositories linked to this project stay selectable (it is the project being edited). */
  currentProjectId?: string | undefined;
  'aria-describedby'?: string | undefined;
};

/**
 * Lists the repositories a GitHub connection can read (public and private) with search and
 * pagination. The list is loaded through a server action; no GitHub token reaches the browser.
 */
export function RepositoryPicker({ connections, value, onChange, currentProjectId, ...aria }: Props) {
  const { t, f } = useI18n();
  const [connectionId, setConnectionId] = useState(value?.connectionId ?? connections[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  // The latest answer and the request it belongs to; anything else on screen is still loading.
  const [result, setResult] = useState<{ key: string; connectionId: string; data: RepositoryPage | null; error: string | null } | null>(null);

  // Debounce typing; a new search starts on the first page.
  useEffect(() => {
    const handle = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(handle);
  }, [search]);

  const key = `${connectionId}|${page}|${query}|${attempt}`;
  useEffect(() => {
    if (!connectionId) return;
    let stale = false;
    const done = (data: RepositoryPage | null, error: string | null) => {
      if (!stale) setResult({ key, connectionId, data, error });
    };
    listGitHubRepositoriesAction({ connectionId, page, query }).then(
      (response) => (response.ok && response.data ? done(response.data, null) : done(null, response.ok ? t('Something went wrong on our side. Please try again.') : response.error)),
      () => done(null, t('Network error. Check your connection and try again.')),
    );
    return () => {
      stale = true;
    };
  }, [key, connectionId, page, query, t]);

  const loading = result?.key !== key;
  // While the next page loads, the previous page of the same connection stays visible (dimmed).
  const data = result?.connectionId === connectionId ? result.data : null;
  const error = loading ? null : (result?.error ?? null);
  const load = () => setAttempt((n) => n + 1);
  const repositories = data?.repositories ?? [];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        {connections.length > 1 ? (
          <Select
            value={connectionId}
            onValueChange={(next) => {
              setConnectionId(next);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label={t('GitHub account')} className="sm:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {connections.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.accountLogin}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <div className="min-w-0 flex-1">
          <SearchInput value={search} onValueChange={setSearch} placeholder={t('Search repositories')} aria-label={t('Search repositories')} />
        </div>
      </div>

      <div className="overflow-hidden rounded-md border border-border bg-surface" aria-busy={loading}>
        {error ? (
          <ErrorState
            title={t('Could not load repositories')}
            description={error}
            actions={
              <Button size="sm" onClick={load}>
                {t('Try again')}
              </Button>
            }
          />
        ) : loading && !data ? (
          <div className="flex flex-col gap-px p-2" role="status" aria-label={t('Loading repositories')}>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : repositories.length === 0 ? (
          query ? (
            <EmptyState icon={<SearchX />} title={t('No matching repositories')} description={t('Nothing matches “{query}”.', { query })} />
          ) : (
            <EmptyState
              icon={<FolderGit2 />}
              title={t('No repositories available')}
              description={t('This GitHub connection cannot read any repository. Adjust the repository access of the GitHub App on GitHub.')}
            />
          )
        ) : (
          <ul role="radiogroup" aria-label={t('Repository')} {...aria} className={cn('max-h-80 divide-y divide-border-subtle overflow-y-auto', loading && 'opacity-60')}>
            {repositories.map((repository) => {
              const selected = value?.repositoryId === repository.id && value.connectionId === connectionId;
              const takenBy = repository.linkedProject && repository.linkedProject.id !== currentProjectId ? repository.linkedProject : null;
              return (
                <li key={repository.id} className="flex items-stretch">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={Boolean(takenBy)}
                    onClick={() => onChange(selected ? null : { connectionId, repositoryId: repository.id, fullName: repository.fullName, defaultBranch: repository.defaultBranch })}
                    className={cn(
                      'focus-ring flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left transition-colors',
                      selected ? 'bg-accent-subtle' : 'hover:bg-surface-hover',
                      takenBy && 'cursor-not-allowed opacity-60 hover:bg-transparent',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn('mt-1 flex size-3.5 shrink-0 items-center justify-center rounded-full border', selected ? 'border-accent-solid' : 'border-border-strong')}
                    >
                      {selected ? <span className="size-1.5 rounded-full bg-accent-solid" /> : null}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate font-mono text-label text-fg">{repository.fullName}</span>
                        <Badge tone="outline" size="sm">
                          {repository.visibility === 'PUBLIC' ? <Globe /> : <Lock />}
                          {t(VISIBILITY_LABEL[repository.visibility])}
                        </Badge>
                        {repository.archived ? <Badge tone="warning" size="sm">{t('Archived')}</Badge> : null}
                        {takenBy ? <Badge tone="neutral" size="sm">{t('Linked to {project}', { project: takenBy.name })}</Badge> : null}
                      </span>
                      {repository.description ? <span className="line-clamp-1 text-caption text-fg-muted">{repository.description}</span> : null}
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-subtle">
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="size-3" aria-hidden />
                          {repository.defaultBranch}
                        </span>
                        {repository.primaryLanguage ? <span>{repository.primaryLanguage}</span> : null}
                      </span>
                    </span>
                  </button>
                  <a
                    href={repository.htmlUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    aria-label={t('Open {repository} on GitHub', { repository: repository.fullName })}
                    className="focus-ring flex items-center px-3 text-fg-subtle hover:text-fg"
                  >
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {data && !error ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-fg-muted" aria-live="polite">
            {t('{count} repositories · page {page} of {pages}', { count: f.formatInteger(data.totalCount), page: data.page, pages: data.totalPages })}
            {data.truncated ? <> · {t('Only the first 1,000 repositories were searched.')}</> : null}
          </p>
          <div className="flex items-center gap-1">
            <Button size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={loading || data.page <= 1} aria-label={t('Previous page')}>
              <ChevronLeft aria-hidden />
            </Button>
            <Button size="sm" onClick={() => setPage((p) => p + 1)} disabled={loading || data.page >= data.totalPages} aria-label={t('Next page')}>
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
