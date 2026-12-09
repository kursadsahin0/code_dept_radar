'use client';

import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import type { ActionResult } from '@/lib/action-result';
import { useI18n } from '@/lib/i18n/client';
import { DeleteProjectDialog } from '@/components/projects/delete-project-dialog';
import { archiveProjectAction, restoreProjectAction, updateAnalysisSettingsAction, updateProjectAction } from '@/modules/projects/actions';

const NETWORK_ERROR = 'Network error. Check your connection and try again.';

/** Shared submit handling for the settings forms: field errors, form error, success toast, refresh. */
function useSettingsForm(submit: () => Promise<ActionResult>) {
  const router = useRouter();
  const { t } = useI18n();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await submit();
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          if (!result.fieldErrors) setFormError(result.error);
          return;
        }
        toast.success(result.message ?? t('Saved.'));
        router.refresh();
      } catch {
        setFormError(t(NETWORK_ERROR));
      }
    });
  }
  return { errors, formError, pending, onSubmit };
}

export function ProjectGeneralForm({ projectId, name: initialName, description: initialDescription, canEdit }: { projectId: string; name: string; description: string; canEdit: boolean }) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const { errors, formError, pending, onSubmit } = useSettingsForm(() => updateProjectAction(projectId, { name, description }));
  const dirty = name.trim() !== initialName || description.trim() !== initialDescription;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
      <Field label={t('Name')} error={errors.name} required>
        {(control) => <Input {...control} name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} disabled={!canEdit} />}
      </Field>
      <Field label={t('Description')} error={errors.description} description={t('Optional.')}>
        {(control) => <Textarea {...control} name="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} disabled={!canEdit} />}
      </Field>
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={pending} disabled={!dirty}>
            {t('Save changes')}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export function AnalysisSettingsForm({
  projectId,
  analysisBranch: initialBranch,
  ignoredPaths: initialPaths,
  defaultBranch,
  canEdit,
}: {
  projectId: string;
  analysisBranch: string;
  ignoredPaths: string;
  defaultBranch: string | null;
  canEdit: boolean;
}) {
  const { t } = useI18n();
  const [analysisBranch, setAnalysisBranch] = useState(initialBranch);
  const [ignoredPaths, setIgnoredPaths] = useState(initialPaths);
  const { errors, formError, pending, onSubmit } = useSettingsForm(() => updateAnalysisSettingsAction(projectId, { analysisBranch, ignoredPaths }));
  const dirty = analysisBranch.trim() !== initialBranch || ignoredPaths.trim() !== initialPaths;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}
      <Field label={t('Branch to analyze')} error={errors.analysisBranch} description={t('Leave empty to use the default branch of the repository.')}>
        {(control) => (
          <Input {...control} name="analysisBranch" value={analysisBranch} onChange={(e) => setAnalysisBranch(e.target.value)} maxLength={200} placeholder={defaultBranch ?? 'main'} className="font-mono" disabled={!canEdit} />
        )}
      </Field>
      <Field label={t('Ignored paths')} error={errors.ignoredPaths} description={t('One glob pattern per line, for example node_modules/** or dist/**.')}>
        {(control) => <Textarea {...control} name="ignoredPaths" value={ignoredPaths} onChange={(e) => setIgnoredPaths(e.target.value)} rows={4} className="font-mono" disabled={!canEdit} />}
      </Field>
      {canEdit ? (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={pending} disabled={!dirty}>
            {t('Save changes')}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** Archive or restore, behind a confirmation. The server re-checks the role. */
export function ArchiveProjectButton({ projectId, name, archived }: { projectId: string; name: string; archived: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{archived ? <ArchiveRestore /> : <Archive />} {archived ? t('Restore project') : t('Archive project')}</Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{archived ? t('Restore {name}?', { name }) : t('Archive {name}?', { name })}</DialogTitle>
          <DialogDescription>
            {archived
              ? t('The project returns to the dashboard and project lists.')
              : t('The project is hidden from the dashboard and project lists. Its repository link, settings and history are kept, and it can be restored later.')}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <DialogBody>
            <FormAlert tone="danger">{error}</FormAlert>
          </DialogBody>
        ) : null}
        <DialogFooter>
          <Button onClick={() => setOpen(false)}>{t('Cancel')}</Button>
          <Button
            variant="primary"
            loading={pending}
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  const result = await (archived ? restoreProjectAction(projectId) : archiveProjectAction(projectId));
                  if (!result.ok) return setError(result.error);
                  toast.success(result.message ?? t('Saved.'));
                  setOpen(false);
                  router.refresh();
                } catch {
                  setError(t(NETWORK_ERROR));
                }
              })
            }
          >
            {archived ? t('Restore project') : t('Archive project')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteProjectButton({ projectId, name }: { projectId: string; name: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Trash2 /> {t('Delete project')}
      </Button>
      <DeleteProjectDialog projectId={projectId} name={name} open={open} onOpenChange={setOpen} redirectTo="/projects" />
    </>
  );
}
