'use client';

import { GitBranch, Play, RotateCcw, Square } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';

import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { cancelAnalysisAction, retryAnalysisAction, startAnalysisAction } from '@/modules/analysis/actions';

const NETWORK_ERROR = 'Network error. Check your connection and try again.';

/** Queues an analysis of the project, optionally of a branch other than the configured one. */
export function RunAnalysisForm({ projectId, defaultBranch, disabledReason }: { projectId: string; defaultBranch: string | null; disabledReason?: string | undefined }) {
  const router = useRouter();
  const { t } = useI18n();
  const [branch, setBranch] = useState('');
  const [branchError, setBranchError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBranchError(undefined);
    startTransition(async () => {
      try {
        const result = await startAnalysisAction(projectId, { branch });
        if (result.ok) {
          toast.success(result.message ?? t('Analysis queued.'));
          setBranch('');
          if (result.data) router.push(`/projects/${projectId}/analyses/${result.data.id}`);
          else router.refresh();
        } else if (result.fieldErrors?.branch) setBranchError(result.fieldErrors.branch);
        else setError(result.error);
      } catch {
        setError(t(NETWORK_ERROR));
      }
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
      {disabledReason ? <FormAlert tone="warning">{disabledReason}</FormAlert> : null}
      {/* Branch input and button form one control, so the button always lines up with the input. */}
      <div className="min-w-0 sm:max-w-xl">
        <Field
          label={t('Branch')}
          error={branchError}
          description={defaultBranch ? t('Leave empty to analyze {branch}.', { branch: defaultBranch }) : t('Leave empty to analyze the default branch of the repository.')}
        >
          {(control) => (
            <div className="flex items-stretch">
              <div className="min-w-0 flex-1">
                <Input
                  {...control}
                  name="branch"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder={defaultBranch ?? 'main'}
                  maxLength={255}
                  autoComplete="off"
                  spellCheck={false}
                  leading={<GitBranch aria-hidden />}
                  className="rounded-r-none font-mono focus-visible:z-10"
                  disabled={Boolean(disabledReason)}
                />
              </div>
              <Button type="submit" variant="primary" loading={pending} disabled={Boolean(disabledReason)} className="-ml-px shrink-0 rounded-l-none">
                <Play /> {pending ? t('Queuing…') : t('Run analysis')}
              </Button>
            </div>
          )}
        </Field>
      </div>
    </form>
  );
}

export function CancelAnalysisButton({ analysisId, requested }: { analysisId: string; requested: boolean }) {
  const router = useRouter();
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      loading={pending}
      disabled={requested}
      onClick={() =>
        startTransition(async () => {
          try {
            const result = await cancelAnalysisAction(analysisId);
            if (result.ok) toast.success(result.message ?? t('Analysis cancelled.'));
            else toast.error(result.error);
          } catch {
            toast.error(t(NETWORK_ERROR));
          }
          router.refresh();
        })
      }
    >
      <Square /> {requested ? t('Cancelling…') : t('Cancel analysis')}
    </Button>
  );
}

export function RetryAnalysisButton({ analysisId, projectId }: { analysisId: string; projectId: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="primary"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          try {
            const result = await retryAnalysisAction(analysisId);
            if (result.ok) {
              toast.success(result.message ?? t('Analysis queued.'));
              if (result.data) return router.push(`/projects/${projectId}/analyses/${result.data.id}`);
            } else toast.error(result.error);
          } catch {
            toast.error(t(NETWORK_ERROR));
          }
          router.refresh();
        })
      }
    >
      <RotateCcw /> {t('Retry analysis')}
    </Button>
  );
}
