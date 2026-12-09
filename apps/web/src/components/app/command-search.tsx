'use client';

import { FolderGit2, Plus, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { CommandEmpty, CommandGroup, CommandItem, CommandMenu } from '@/components/ui/search';
import { Kbd } from '@/components/ui/kbd';
import { Spinner } from '@/components/ui/spinner';
import { searchProjectsAction } from '@/modules/projects/actions';
import { NAV_GROUPS, SETTINGS_ITEM } from './nav';
import { useI18n } from '@/lib/i18n/client';

type ProjectHit = { id: string; name: string; repository: string | null };

/** ⌘K / Ctrl+K: jump to pages and search the active organization's projects (server-side, org-scoped). */
export function CommandSearch() {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectHit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, startLoading] = useTransition();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    startLoading(async () => {
      try {
        const result = await searchProjectsAction('');
        setFailed(!result.ok);
        setProjects(result.ok ? (result.data ?? []) : []);
      } catch {
        setFailed(true);
        setProjects([]);
      }
    });
  }, [open]);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  const pages = [...NAV_GROUPS.flatMap((g) => g.items), SETTINGS_ITEM];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="focus-ring flex h-(--control-sm) w-(--control-sm) items-center justify-center gap-2 rounded-md text-label text-fg-muted transition-colors hover:bg-surface-hover md:w-full md:justify-start md:border md:border-border md:bg-surface-sunken md:px-2.5 md:text-fg-subtle md:hover:border-border-strong md:hover:bg-surface-sunken"
        aria-label={t('Search (⌘K)')}
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="hidden flex-1 truncate text-left md:inline">{t('Search…')}</span>
        <Kbd className="hidden md:inline-flex">⌘K</Kbd>
      </button>
      <CommandMenu open={open} onOpenChange={setOpen} placeholder={t('Search projects and pages…')}>
        <CommandEmpty>{t('No results found.')}</CommandEmpty>
        <CommandGroup heading={t('Projects')}>
          {loading && projects === null ? (
            <div className="flex items-center gap-2 px-2 py-2 text-label text-fg-muted">
              <Spinner /> {t('Loading projects…')}
            </div>
          ) : failed ? (
            <p className="px-2 py-2 text-label text-danger-text">{t('Could not load projects.')}</p>
          ) : (
            projects?.map((p) => (
              <CommandItem key={p.id} value={`project ${p.name} ${p.repository ?? ''}`} onSelect={() => go(`/projects?q=${encodeURIComponent(p.name)}`)}>
                <FolderGit2 />
                <span className="truncate">{p.name}</span>
                {p.repository ? <span className="ml-auto truncate font-mono text-caption text-fg-subtle">{p.repository}</span> : null}
              </CommandItem>
            ))
          )}
          <CommandItem value="create new project" onSelect={() => go('/projects/new')}>
            <Plus />
            {t('Create project')}
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading={t('Pages')}>
          {pages.map((item) => {
            const Icon = item.icon;
            return (
              <CommandItem key={item.href} value={`page ${item.label} ${t(item.label)}`} onSelect={() => go(item.href)}>
                <Icon />
                {t(item.label)}
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandMenu>
    </>
  );
}
