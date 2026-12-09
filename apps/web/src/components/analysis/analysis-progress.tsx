'use client';

import type { RunStatus } from '@cdr/shared/domain';
import { Check, X } from 'lucide-react';

import { Progress } from '@/components/ui/progress';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { RunStatusBadge } from './status';

/** Pipeline stages as shown to users. PENDING and QUEUED are one "Queue" step. */
const STEPS = [
  { label: 'Queue', statuses: ['PENDING', 'QUEUED'] },
  { label: 'Fetch', statuses: ['FETCHING'] },
  { label: 'Discover', statuses: ['DISCOVERING_FILES'] },
  { label: 'Languages', statuses: ['DETECTING_LANGUAGES'] },
  { label: 'Parse', statuses: ['PARSING'] },
  { label: 'Metrics', statuses: ['COLLECTING_METRICS'] },
  { label: 'Debt', statuses: ['DETECTING_DEBT'] },
  { label: 'Save', statuses: ['PERSISTING'] },
] as const satisfies readonly { label: string; statuses: readonly RunStatus[] }[];

export type AnalysisStage = (typeof STEPS)[number]['statuses'][number];

type AnalysisProgressProps = {
  status: RunStatus;
  /** For FAILED / CANCELLED / TIMED_OUT: the stage the run stopped in, when known. */
  stoppedAt?: AnalysisStage | undefined;
  /** Files processed so far out of the files that will be read, as recorded by the worker. */
  files?: { done: number; total: number } | undefined;
  /** Short secondary text, e.g. a user-safe error message. */
  detail?: string | undefined;
  className?: string | undefined;
};

type StepState = 'done' | 'current' | 'pending' | 'stopped';

function stepStates(status: RunStatus, stoppedAt: AnalysisStage | undefined): StepState[] {
  if (status === 'COMPLETED') return STEPS.map(() => 'done');
  const stopped = status === 'FAILED' || status === 'CANCELLED' || status === 'TIMED_OUT';
  const at = stopped ? stoppedAt : (status as AnalysisStage);
  // Stopped without a known stage: no step is claimed as reached.
  if (!at) return STEPS.map(() => 'pending');
  const index = STEPS.findIndex((step) => (step.statuses as readonly string[]).includes(at));
  return STEPS.map((_, i) => (i < index ? 'done' : i === index ? (stopped ? 'stopped' : 'current') : 'pending'));
}

/**
 * Progress of an analysis through the pipeline. Every value shown is a recorded fact: the stage is
 * the analysis' status and the file bar is processed ÷ planned files. Stages without a measurable
 * amount of work show an indeterminate sweep, never an invented percentage.
 */
export function AnalysisProgress({ status, stoppedAt, files, detail, className }: AnalysisProgressProps) {
  const { t, f } = useI18n();
  const states = stepStates(status, stoppedAt);
  const showFiles = status === 'PARSING' && files && files.total > 0;

  return (
    <div className={cn('flex flex-col gap-3', className)} aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <RunStatusBadge status={status} />
        {showFiles ? (
          <span className="numeric text-caption text-fg-muted">{t('{done} of {total} files', { done: f.formatInteger(files.done), total: f.formatInteger(files.total) })}</span>
        ) : detail ? (
          <span className="text-caption text-fg-muted">{detail}</span>
        ) : null}
      </div>

      <ol className="grid grid-cols-7 gap-1" aria-label={t('Analysis steps')}>
        {STEPS.map((step, i) => {
          const state = states[i] ?? 'pending';
          return (
            <li key={step.label} className="flex min-w-0 flex-col gap-1.5">
              <span
                className={cn(
                  'relative h-1 overflow-hidden rounded-full',
                  state === 'done' && 'bg-success',
                  state === 'pending' && 'bg-chart-track',
                  state === 'stopped' && (status === 'FAILED' ? 'bg-danger' : 'bg-fg-subtle'),
                  state === 'current' && 'bg-chart-track',
                )}
              >
                {state === 'current' ? <span className="absolute inset-y-0 w-2/5 animate-indeterminate rounded-full bg-accent" /> : null}
              </span>
              <span
                className={cn(
                  'flex items-center gap-1 truncate text-caption',
                  state === 'pending' ? 'text-fg-subtle' : 'text-fg-muted',
                  state === 'current' && 'text-fg',
                  // On narrow screens only the active step keeps its label.
                  state !== 'current' && state !== 'stopped' && 'max-md:sr-only',
                )}
              >
                {state === 'done' ? <Check className="size-3 shrink-0 text-success-text" aria-hidden /> : null}
                {state === 'stopped' ? <X className="size-3 shrink-0 text-danger-text" aria-hidden /> : null}
                {t(step.label)}
                <span className="sr-only">{state === 'done' ? ` (${t('done')})` : state === 'current' ? ` (${t('in progress')})` : state === 'stopped' ? ` (${t('stopped')})` : ''}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {showFiles ? <Progress value={(files.done / files.total) * 100} label={t('Files processed')} size="sm" /> : null}
    </div>
  );
}
