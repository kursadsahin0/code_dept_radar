'use client';

import type { Severity } from '@cdr/shared/domain';
import { Check, ChevronDown, FolderKanban } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Popover } from 'radix-ui';
import { useMemo, useState } from 'react';

import { SEVERITY_META } from '@/components/analysis/meta';
import { fieldBase } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

export type IssueFilterProject = { id: string; name: string; open: number; critical: number; analyzed: boolean };

const SEVERITY_ORDER: readonly Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];

export function issuesHref(projectId: string | undefined, severity: Severity | undefined): string {
  const query = new URLSearchParams();
  if (projectId) query.set('project', projectId);
  if (severity) query.set('severity', severity);
  const text = query.toString();
  return text ? `/issues?${text}` : '/issues';
}

/**
 * Project and severity filters of the issues page, kept in the URL. The project picker is a
 * searchable list, so it stays usable with many projects.
 */
export function IssueFilters({ projects, projectId, severity, totalOpen }: { projects: readonly IssueFilterProject[]; projectId: string | undefined; severity: Severity | undefined; totalOpen: number }) {
  const router = useRouter();
  const { t, f } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = projects.find((p) => p.id === projectId);

  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? projects.filter((p) => p.name.toLocaleLowerCase().includes(needle)) : projects;
  }, [projects, query]);

  const choose = (id: string | undefined) => {
    setOpen(false);
    setQuery('');
    router.push(issuesHref(id, severity));
  };

  const item = (active: boolean) =>
    cn(
      'focus-ring flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-label outline-none',
      active ? 'bg-surface-active text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
    );

  return (
    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-label={t('Project')}
          className={cn(fieldBase, 'flex h-(--control-md) w-full cursor-pointer items-center gap-2 px-2.5 text-left sm:w-72')}
        >
          <FolderKanban className="size-4 shrink-0 text-fg-subtle" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{selected ? selected.name : t('All projects')}</span>
          <ChevronDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={4}
            className="z-50 w-(--radix-popover-trigger-width) min-w-72 rounded-lg border border-border bg-surface-elevated p-1 shadow-overlay data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in"
          >
            {projects.length > 6 ? (
              <div className="p-1">
                <SearchInput value={query} onValueChange={setQuery} placeholder={t('Search projects')} aria-label={t('Search projects')} autoFocus />
              </div>
            ) : null}
            <ul className="max-h-72 overflow-y-auto" aria-label={t('Projects')}>
              {query ? null : (
                <li>
                  <button type="button" className={item(!projectId)} onClick={() => choose(undefined)}>
                    <span className="flex-1 truncate">{t('All projects')}</span>
                    <span className="numeric text-caption text-fg-subtle">{f.formatInteger(totalOpen)}</span>
                    {!projectId ? <Check className="size-4 shrink-0" aria-hidden /> : <span className="size-4 shrink-0" />}
                  </button>
                </li>
              )}
              {matches.map((p) => (
                <li key={p.id}>
                  <button type="button" className={item(p.id === projectId)} onClick={() => choose(p.id)}>
                    <span className="flex-1 truncate">{p.name}</span>
                    {p.critical > 0 ? <span className="size-1.5 shrink-0 rounded-full bg-danger-solid" aria-label={t('{count} critical', { count: f.formatInteger(p.critical) })} /> : null}
                    <span className="numeric text-caption text-fg-subtle">{p.analyzed ? f.formatInteger(p.open) : '—'}</span>
                    {p.id === projectId ? <Check className="size-4 shrink-0" aria-hidden /> : <span className="size-4 shrink-0" />}
                  </button>
                </li>
              ))}
              {matches.length === 0 ? <li className="px-2 py-3 text-caption text-fg-subtle">{t('No projects match your search.')}</li> : null}
            </ul>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      <Select value={severity ?? 'ALL'} onValueChange={(value) => router.push(issuesHref(projectId, value === 'ALL' ? undefined : (value as Severity)))}>
        <SelectTrigger aria-label={t('Severity')} className="w-full sm:w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">{t('All severities')}</SelectItem>
          {SEVERITY_ORDER.map((s) => (
            <SelectItem key={s} value={s}>
              {t(SEVERITY_META[s].label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
