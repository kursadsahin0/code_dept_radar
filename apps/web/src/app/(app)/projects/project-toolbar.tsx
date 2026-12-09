'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { SearchInput } from '@/components/ui/search';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n/client';
import type { ProjectSort, RepositoryFilter, StatusFilter } from '@/modules/projects/schemas';

type Filters = { query: string; sort: ProjectSort; repository: RepositoryFilter; status: StatusFilter };

export function projectsHref(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.query) params.set('q', filters.query);
  if (filters.sort !== 'created') params.set('sort', filters.sort);
  if (filters.repository !== 'all') params.set('repo', filters.repository);
  if (filters.status !== 'active') params.set('status', filters.status);
  const search = params.toString();
  return search ? `/projects?${search}` : '/projects';
}

/** Search, sort and filters for the server-rendered project list, kept in the URL. */
export function ProjectToolbar(initial: Filters) {
  const router = useRouter();
  const { t } = useI18n();
  const [query, setQuery] = useState(initial.query);
  const { sort, repository, status } = initial;

  const go = (patch: Partial<Filters>) => router.replace(projectsHref({ query: query.trim(), sort, repository, status, ...patch }));

  // Debounced search. Nothing to do while the URL already shows what is typed.
  useEffect(() => {
    const next = query.trim();
    if (next === initial.query) return;
    const handle = setTimeout(() => router.replace(projectsHref({ query: next, sort, repository, status })), 250);
    return () => clearTimeout(handle);
  }, [query, initial.query, sort, repository, status, router]);

  return (
    <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
      <div className="lg:w-80">
        <SearchInput value={query} onValueChange={setQuery} placeholder={t('Search projects by name')} aria-label={t('Search projects by name')} hotkey />
      </div>
      <div className="flex flex-wrap gap-2 lg:ml-auto">
        <Select value={initial.repository} onValueChange={(repository) => go({ repository: repository as RepositoryFilter })}>
          <SelectTrigger size="sm" aria-label={t('Repository filter')} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('All repositories')}</SelectItem>
            <SelectItem value="linked">{t('Repository linked')}</SelectItem>
            <SelectItem value="unlinked">{t('No repository')}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={initial.status} onValueChange={(status) => go({ status: status as StatusFilter })}>
          <SelectTrigger size="sm" aria-label={t('Project status')} className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">{t('Active')}</SelectItem>
            <SelectItem value="archived">{t('Archived')}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={initial.sort} onValueChange={(sort) => go({ sort: sort as ProjectSort })}>
          <SelectTrigger size="sm" aria-label={t('Sort by')} className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="created">{t('Newest first')}</SelectItem>
            <SelectItem value="synced">{t('Last synced')}</SelectItem>
            <SelectItem value="name">{t('Name (A–Z)')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
