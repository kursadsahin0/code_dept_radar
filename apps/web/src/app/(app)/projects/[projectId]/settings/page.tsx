import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getI18n } from '@/lib/i18n/server';
import { can } from '@/server/authz/permissions';
import { loadProject } from '../load';
import { AnalysisSettingsForm, ArchiveProjectButton, DeleteProjectButton, ProjectGeneralForm } from './project-forms';

export default async function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx, project } = await loadProject((await params).projectId);
  const { t } = await getI18n();
  const canEdit = can(ctx.role, 'project:update');
  const canArchive = can(ctx.role, 'project:archive');
  const canDelete = can(ctx.role, 'project:delete');
  const archived = Boolean(project.archivedAt);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('General')}</CardTitle>
          <CardDescription>{t('The name is unique among the active projects of this organization.')}</CardDescription>
        </CardHeader>
        <CardContent className="pb-4">
          {/* Keyed by the saved values so the form resets its "unsaved changes" state after a save. */}
          <ProjectGeneralForm key={`${project.name}|${project.description ?? ''}`} projectId={project.id} name={project.name} description={project.description ?? ''} canEdit={canEdit} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('Analysis configuration')}</CardTitle>
          <CardDescription>{t('Used by the next analysis of this project. Nothing runs when you save.')}</CardDescription>
        </CardHeader>
        <CardContent className="pb-4">
          <AnalysisSettingsForm
            key={`${project.analysisBranch ?? ''}|${project.ignoredPaths.join('\n')}`}
            projectId={project.id}
            analysisBranch={project.analysisBranch ?? ''}
            ignoredPaths={project.ignoredPaths.join('\n')}
            defaultBranch={project.repository?.defaultBranch ?? null}
            canEdit={canEdit}
          />
        </CardContent>
      </Card>

      {canArchive || canDelete ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('Danger zone')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col divide-y divide-border-subtle pb-2">
            {canArchive ? (
              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-label text-fg">{archived ? t('Restore this project') : t('Archive this project')}</p>
                  <p className="text-caption text-fg-muted">{archived ? t('Make the project active again.') : t('Hide the project without deleting anything. It can be restored later.')}</p>
                </div>
                <ArchiveProjectButton projectId={project.id} name={project.name} archived={archived} />
              </div>
            ) : null}
            {canDelete ? (
              <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-label text-fg">{t('Delete this project')}</p>
                  <p className="text-caption text-fg-muted">{t('Permanently delete the project, its repository link and its analyses.')}</p>
                </div>
                <DeleteProjectButton projectId={project.id} name={project.name} />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <p className="text-caption text-fg-subtle">{t('Only owners and admins can archive or delete a project.')}</p>
      )}
    </div>
  );
}
