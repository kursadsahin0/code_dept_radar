import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** Empty state inside a dashboard card: dotted panel with an icon, one line of guidance and a next action. */
export function PanelEmpty({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'dot-grid flex min-h-44 flex-1 flex-col items-center justify-center gap-3 rounded-md border border-border-subtle bg-surface-sunken/60 px-6 py-8 text-center',
        className,
      )}
    >
      <span className="flex size-9 items-center justify-center rounded-md bg-surface-active text-fg-muted [&_svg]:size-4.5" aria-hidden>
        {icon}
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-label text-fg">{title}</p>
        <div className="text-caption text-fg-muted">{description}</div>
      </div>
      {action}
    </div>
  );
}
