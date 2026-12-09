import { TriangleExclamationPoint } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { CopyButton } from './copy-button';

type EmptyStateProps = {
  /** One Lucide icon that names the missing object (e.g. FolderGit2 for "no projects"). */
  icon: ReactNode;
  title: string;
  /** What the user can do next, in one or two sentences. */
  description?: ReactNode | undefined;
  /** Primary (and at most one secondary) action. */
  actions?: ReactNode | undefined;
  /** `page` for a whole view, `inline` inside a card or table. */
  size?: 'page' | 'inline' | undefined;
  className?: string | undefined;
};

/**
 * Shown when there is genuinely nothing to display. Never fill an empty state with sample data
 * presented as real analysis — explain what will appear and how to get there.
 */
export function EmptyState({ icon, title, description, actions, size = 'inline', className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'page' ? 'gap-4 px-6 py-20' : 'gap-3 px-4 py-10',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-md border border-border bg-surface-elevated text-fg-muted shadow-card',
          size === 'page' ? 'size-11 [&_svg]:size-5' : 'size-9 [&_svg]:size-4.5',
        )}
        aria-hidden
      >
        {icon}
      </div>
      <div className="flex max-w-sm flex-col gap-1">
        <h3 className={cn('text-fg', size === 'page' ? 'text-heading' : 'text-subheading')}>{title}</h3>
        {description ? <p className="text-body text-fg-muted">{description}</p> : null}
      </div>
      {actions ? <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </div>
  );
}

type ErrorStateProps = {
  title?: string | undefined;
  /** User-safe explanation. Never render raw error messages or stack traces. */
  description?: ReactNode | undefined;
  /** Request/correlation ID so users can reference the failure in support requests. */
  errorId?: string | undefined;
  /** Retry or recovery action. */
  actions?: ReactNode | undefined;
  size?: 'page' | 'inline' | undefined;
  className?: string | undefined;
};

export function ErrorState({
  title = 'Something went wrong',
  description = 'This content could not be loaded. Try again in a moment.',
  errorId,
  actions,
  size = 'inline',
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'page' ? 'gap-4 px-6 py-20' : 'gap-3 px-4 py-10',
        className,
      )}
    >
      <div
        className="flex size-9 items-center justify-center rounded-md border border-danger/30 bg-danger-subtle text-danger-text [&_svg]:size-4.5"
        aria-hidden
      >
        <TriangleExclamationPoint />
      </div>
      <div className="flex max-w-sm flex-col gap-1">
        <h3 className={cn('text-fg', size === 'page' ? 'text-heading' : 'text-subheading')}>{title}</h3>
        <p className="text-body text-fg-muted">{description}</p>
      </div>
      {errorId ? (
        <div className="flex items-center gap-1 rounded-md border border-border bg-surface-sunken py-0.5 pr-0.5 pl-2">
          <span className="text-caption text-fg-subtle">Error ID</span>
          <code className="text-caption text-fg-muted">{errorId}</code>
          <CopyButton value={errorId} label="Copy error ID" />
        </div>
      ) : null}
      {actions ? <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div> : null}
    </div>
  );
}
