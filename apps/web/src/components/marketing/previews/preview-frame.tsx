import { FlaskConical } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { getI18n } from '@/lib/i18n/server';

export const ILLUSTRATIVE_NOTE = 'Illustrative data — not an analysis of a real repository.';

/**
 * Window chrome around a product preview. Previews are pictures of the planned interface:
 * the content is `inert` (nothing inside is focusable or clickable, so nothing pretends to work)
 * and every frame carries a visible "Illustrative data" label.
 */
export async function PreviewFrame({
  title,
  label,
  children,
  className,
  bodyClassName,
}: {
  /** Text shown in the title bar. */
  title: string;
  /** Accessible description of what the preview shows. */
  label: string;
  children: ReactNode;
  className?: string | undefined;
  bodyClassName?: string | undefined;
}) {
  const { t } = await getI18n();
  return (
    <figure className={cn('relative overflow-hidden rounded-xl border border-border bg-surface shadow-dialog', className)}>
      <div className="flex h-9 items-center gap-3 border-b border-border-subtle bg-surface-sunken px-3">
        <div className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
        </div>
        <div className="mx-auto h-5.5 min-w-0 max-w-sm flex-1 truncate rounded-sm bg-surface px-3 text-center text-micro leading-5.5 text-fg-subtle">
          {title}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-xs bg-warning-subtle px-1.5 py-0.5 text-micro font-medium text-warning-text">
          <FlaskConical className="size-3" aria-hidden />
          {t('Illustrative data')}
        </span>
      </div>
      <div inert aria-hidden className={cn('select-none', bodyClassName)}>
        {children}
      </div>
      <figcaption className="sr-only">
        {label} {t(ILLUSTRATIVE_NOTE)}
      </figcaption>
    </figure>
  );
}

/** Small card used inside previews (mirrors the app's card styling at preview scale). */
export function PreviewPanel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string | undefined }) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-lg border border-border bg-surface-elevated/60', className)}>
      {title ? (
        <div className="flex items-center justify-between gap-2 px-3.5 pt-3">
          <p className="text-caption font-medium text-fg">{title}</p>
          {action}
        </div>
      ) : null}
      <div className="flex-1 p-3.5">{children}</div>
    </div>
  );
}
