'use client';

import type { IssueStatus, RunStatus } from '@cdr/shared/domain';
import {
  Ban,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleSlash,
  CircleX,
  Clock,
  Eye,
  FolderGit2,
  Hourglass,
  LinkOff,
  RefreshCw,
  RotateCcw,
  TriangleExclamationPoint,
  type LucideIcon,
} from 'lucide-react';

import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { ISSUE_STATUS_LABEL, RUN_STATUS_LABEL } from './meta';
import { useI18n } from '@/lib/i18n/client';

type StatusStyle = { icon: LucideIcon | 'spinner'; className: string };

// ───────────────────────────── Issue status ─────────────────────────────

const ISSUE_STATUS_STYLE: Record<IssueStatus, StatusStyle> = {
  OPEN: { icon: CircleDot, className: 'text-accent-text' },
  REOPENED: { icon: RotateCcw, className: 'text-warning-text' },
  ACKNOWLEDGED: { icon: Eye, className: 'text-fg-muted' },
  RESOLVED: { icon: CircleCheck, className: 'text-success-text' },
  WONT_FIX: { icon: CircleSlash, className: 'text-fg-subtle' },
  FALSE_POSITIVE: { icon: Ban, className: 'text-fg-subtle' },
};

function StatusLabel({ style, label, className }: { style: StatusStyle; label: string; className?: string | undefined }) {
  const Icon = style.icon;
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-label text-fg', className)}>
      {Icon === 'spinner' ? (
        <Spinner className={cn('size-3.5', style.className)} />
      ) : (
        <Icon className={cn('size-3.5 shrink-0', style.className)} aria-hidden />
      )}
      <span>{label}</span>
    </span>
  );
}

export function IssueStatusBadge({ status, className }: { status: IssueStatus; className?: string | undefined }) {
  const { t } = useI18n();
  return <StatusLabel style={ISSUE_STATUS_STYLE[status]} label={t(ISSUE_STATUS_LABEL[status])} className={className} />;
}

// ───────────────────────────── Run status ─────────────────────────────

const RUN_STATUS_STYLE: Record<RunStatus, StatusStyle> = {
  PENDING: { icon: Clock, className: 'text-fg-subtle' },
  QUEUED: { icon: Clock, className: 'text-fg-subtle' },
  FETCHING: { icon: 'spinner', className: 'text-accent-text' },
  DISCOVERING_FILES: { icon: 'spinner', className: 'text-accent-text' },
  DETECTING_LANGUAGES: { icon: 'spinner', className: 'text-accent-text' },
  PARSING: { icon: 'spinner', className: 'text-accent-text' },
  COLLECTING_METRICS: { icon: 'spinner', className: 'text-accent-text' },
  DETECTING_DEBT: { icon: 'spinner', className: 'text-accent-text' },
  PERSISTING: { icon: 'spinner', className: 'text-accent-text' },
  COMPLETED: { icon: CircleCheck, className: 'text-success-text' },
  FAILED: { icon: CircleX, className: 'text-danger-text' },
  CANCELLED: { icon: CircleSlash, className: 'text-fg-subtle' },
  TIMED_OUT: { icon: Hourglass, className: 'text-warning-text' },
};

export function RunStatusBadge({ status, className }: { status: RunStatus; className?: string | undefined }) {
  const { t } = useI18n();
  return <StatusLabel style={RUN_STATUS_STYLE[status]} label={t(RUN_STATUS_LABEL[status])} className={className} />;
}

// ───────────────────────────── Repository status ─────────────────────────────

export type RepositoryState = 'connected' | 'syncing' | 'not_analyzed' | 'analysis_failed' | 'access_revoked';

const REPOSITORY_STATUS: Record<RepositoryState, StatusStyle & { label: string; description: string }> = {
  connected: { icon: FolderGit2, className: 'text-success-text', label: 'Connected', description: 'Analyses run on push' },
  syncing: { icon: RefreshCw, className: 'text-accent-text', label: 'Syncing', description: 'Refreshing repository list' },
  not_analyzed: { icon: CircleDashed, className: 'text-fg-subtle', label: 'Not analyzed', description: 'No analysis has run yet' },
  analysis_failed: {
    icon: TriangleExclamationPoint,
    className: 'text-danger-text',
    label: 'Last analysis failed',
    description: 'See the run for details',
  },
  access_revoked: {
    icon: LinkOff,
    className: 'text-warning-text',
    label: 'Access revoked',
    description: 'Reinstall the GitHub App to resume',
  },
};

export function RepositoryStatus({
  state,
  showDescription = false,
  className,
}: {
  state: RepositoryState;
  showDescription?: boolean | undefined;
  className?: string | undefined;
}) {
  const meta = REPOSITORY_STATUS[state];
  return (
    <span className={cn('inline-flex flex-col gap-0.5', className)}>
      <StatusLabel style={meta} label={meta.label} />
      {showDescription ? <span className="pl-5 text-caption text-fg-muted">{meta.description}</span> : null}
    </span>
  );
}
