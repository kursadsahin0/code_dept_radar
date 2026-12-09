import { ArrowUpRight, FileText, GitBranch, Play, Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { getI18n } from '@/lib/i18n/server';

const tile = 'flex min-h-20 items-start gap-3 rounded-md border p-3 text-left';

function ActionLink({ href, icon, title, description, primary = false }: { href: string; icon: ReactNode; title: string; description: string; primary?: boolean }) {
  return (
    <Link
      href={href}
      className={cn(
        tile,
        'focus-ring group transition-colors',
        primary ? 'border-transparent bg-accent-solid text-fg-on-accent hover:bg-accent-solid-hover' : 'border-border-subtle bg-surface-sunken/60 hover:border-border-strong hover:bg-surface-hover',
      )}
    >
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-md [&_svg]:size-4', primary ? 'bg-fg-on-accent/15' : 'bg-surface-active text-fg')} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-label font-medium', !primary && 'text-fg')}>{title}</span>
        <span className={cn('block text-caption', primary ? 'opacity-80' : 'text-fg-muted')}>{description}</span>
      </span>
      <ArrowUpRight className="size-4 shrink-0 opacity-70 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

export async function QuickActions() {
  const { t } = await getI18n();
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
      <ActionLink primary href="/projects/new" icon={<Plus />} title={t('Add project')} description={t('Register a repository in this organization.')} />
      <ActionLink href="/settings/integrations" icon={<GitBranch />} title={t('Connect repository')} description={t('Connect GitHub to link public and private repositories.')} />
      <ActionLink href="/projects" icon={<Play />} title={t('Start analysis')} description={t('Open a project and run an analysis from its Analysis history tab.')} />
      <ActionLink href="/reports" icon={<FileText />} title={t('View reports')} description={t('Summaries of completed analyses.')} />
    </div>
  );
}
