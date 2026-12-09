'use client';

import { Activity, Bug, Ellipsis, FolderOpen, Settings, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useI18n } from '@/lib/i18n/client';
import { DeleteProjectDialog } from './delete-project-dialog';

/** Row menu of a project in the project lists. Delete is offered only when the role allows it. */
export function ProjectRowMenu({ projectId, projectName, canDelete }: { projectId: string; projectName: string; canDelete: boolean }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('Actions for {name}', { name: projectName })}>
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/projects/${projectId}`}>
              <FolderOpen aria-hidden /> {t('Open project')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/analyses?project=${projectId}`}>
              <Activity aria-hidden /> {t('View analyses')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/issues?project=${projectId}`}>
              <Bug aria-hidden /> {t('View issues')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/projects/${projectId}/settings`}>
              <Settings aria-hidden /> {t('Project settings')}
            </Link>
          </DropdownMenuItem>
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" onSelect={() => setConfirming(true)}>
                <Trash2 aria-hidden /> {t('Delete project')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteProjectDialog projectId={projectId} name={projectName} open={confirming} onOpenChange={setConfirming} />
    </>
  );
}
