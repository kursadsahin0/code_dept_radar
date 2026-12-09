import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Badge } from '@/components/ui/badge';
import { getI18n } from '@/lib/i18n/server';
import { loadProject } from './load';
import { ProjectNav } from './project-nav';

export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }) {
  const { project } = await loadProject((await params).projectId);
  return { title: project.name };
}

export default async function ProjectLayout({ children, params }: { children: ReactNode; params: Promise<{ projectId: string }> }) {
  const { project } = await loadProject((await params).projectId);
  const { t, f } = await getI18n();

  return (
    <>
      <Link href="/projects" className="focus-ring mb-3 inline-flex w-fit items-center gap-1 rounded-xs text-label text-fg-muted hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> {t('Projects')}
      </Link>
      <div className="mb-5 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="min-w-0 truncate text-title text-fg">{project.name}</h1>
          {project.status === 'ARCHIVED' ? <Badge tone="outline">{t('Archived')}</Badge> : <Badge tone="success" dot>{t('Active')}</Badge>}
        </div>
        <p className="mt-1 max-w-2xl text-body text-fg-muted">{project.description ?? t('Created {date}.', { date: f.formatDate(project.createdAt) })}</p>
      </div>
      {project.archivedAt ? (
        <FormAlert tone="warning" title={t('This project is archived')} className="mb-5">
          {t('Archived {date}. It is hidden from the dashboard and lists until it is restored in the project settings.', { date: f.formatDate(project.archivedAt) })}
        </FormAlert>
      ) : null}
      <ProjectNav projectId={project.id} />
      {children}
    </>
  );
}
