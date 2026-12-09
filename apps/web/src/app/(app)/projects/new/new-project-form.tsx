'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { RepositoryPicker, type PickedRepository, type PickerConnection } from '@/components/projects/repository-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { createProjectAction } from '@/modules/projects/actions';

type GitHubState = { configured: boolean; canManage: boolean; inactiveConnections: number };

const EMPTY = { name: '', description: '', repositoryUrl: '', analysisBranch: '', ignoredPaths: '' };

export function NewProjectForm({ connections, github }: { connections: PickerConnection[]; github: GitHubState }) {
  const router = useRouter();
  const { t } = useI18n();
  const [values, setValues] = useState(EMPTY);
  const [repository, setRepository] = useState<PickedRepository | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const connected = connections.length > 0;

  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setErrors({});
    startTransition(async () => {
      try {
        const result = await createProjectAction({
          name: values.name,
          description: values.description,
          analysisBranch: values.analysisBranch,
          ignoredPaths: values.ignoredPaths,
          ...(repository ? { githubRepository: { connectionId: repository.connectionId, repositoryId: repository.repositoryId } } : connected ? {} : { repositoryUrl: values.repositoryUrl }),
        });
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          setFormError(result.error);
          return;
        }
        toast.success(result.message ?? t('Project created.'));
        router.push(result.data ? `/projects/${result.data.id}` : '/projects');
        router.refresh();
      } catch {
        setFormError(t('Network error. Check your connection and try again.'));
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-3xl flex-col gap-6">
      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('Details')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pb-4">
          <Field label={t('Name')} error={errors.name} description={t('Unique among the active projects of this organization.')} required>
            {(control) => <Input {...control} name="name" value={values.name} onChange={set('name')} maxLength={80} autoFocus />}
          </Field>
          <Field label={t('Description')} error={errors.description} description={t('Optional.')}>
            {(control) => <Textarea {...control} name="description" value={values.description} onChange={set('description')} maxLength={500} rows={2} />}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('GitHub repository')}</CardTitle>
          <CardDescription>
            {connected
              ? t('Optional. Pick a repository the GitHub connection can read. It is checked with GitHub before the project is saved.')
              : t('Optional. You can link a repository after the project is created.')}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pb-4">
          {connected ? (
            <>
              <RepositoryPicker connections={connections} value={repository} onChange={setRepository} />
              {errors.repository || errors.githubRepository ? <p role="alert" className="text-caption text-danger-text">{errors.repository ?? errors.githubRepository}</p> : null}
              <p className="text-caption text-fg-muted">
                {repository ? t('Selected: {repository}', { repository: repository.fullName }) : t('No repository selected. The project will be created without one.')}
              </p>
            </>
          ) : (
            <>
              <FormAlert tone="info" title={github.configured ? (github.inactiveConnections > 0 ? t('The GitHub connection is not active') : t('GitHub is not connected')) : t('GitHub integration is not configured')}>
                {!github.configured
                  ? t('This deployment has no GitHub App settings yet, so repositories cannot be listed. An administrator must configure it first.')
                  : github.canManage
                    ? t('Connect a GitHub account to pick from its repositories.')
                    : t('Ask an owner or admin of this organization to connect GitHub.')}{' '}
                {github.configured && github.canManage ? (
                  <Link href="/settings/integrations" className="focus-ring rounded-xs text-accent-text hover:underline">
                    {t('Open integrations')}
                  </Link>
                ) : null}
              </FormAlert>
              <Field
                label={t('Repository URL')}
                error={errors.repositoryUrl ?? errors.repository}
                description={t('Optional. Stored as a reference only: it is not verified and grants no access. For example https://github.com/owner/name')}
              >
                {(control) => <Input {...control} name="repositoryUrl" type="url" inputMode="url" value={values.repositoryUrl} onChange={set('repositoryUrl')} maxLength={300} className="font-mono" />}
              </Field>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('Analysis configuration')}</CardTitle>
          <CardDescription>{t('Used by the analyses of this project. Nothing runs when you save.')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 pb-4">
          <Field label={t('Branch to analyze')} error={errors.analysisBranch} description={t('Leave empty to use the default branch of the repository.')}>
            {(control) => (
              <Input {...control} name="analysisBranch" value={values.analysisBranch} onChange={set('analysisBranch')} maxLength={200} placeholder={repository?.defaultBranch ?? 'main'} className="font-mono" />
            )}
          </Field>
          <Field label={t('Ignored paths')} error={errors.ignoredPaths} description={t('One glob pattern per line, for example node_modules/** or dist/**.')}>
            {(control) => <Textarea {...control} name="ignoredPaths" value={values.ignoredPaths} onChange={set('ignoredPaths')} rows={3} className="font-mono" />}
          </Field>
        </CardContent>
      </Card>

      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild>
          <Link href="/projects">{t('Cancel')}</Link>
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          {t('Create project')}
        </Button>
      </div>
    </form>
  );
}
