'use client';

import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/client';

/** Line or line range indicator: `L42` or `L42–58`. */
export function LineReference({
  start,
  end,
  className,
}: {
  start: number;
  end?: number | undefined;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const isRange = end !== undefined && end > start;
  return (
    <span
      className={cn('shrink-0 rounded-xs bg-surface-active px-1 font-mono text-caption text-fg-muted numeric', className)}
      aria-label={isRange ? t('Lines {start} to {end}', { start, end: end ?? start }) : t('Line {start}', { start })}
    >
      L{start}
      {isRange ? `–${end}` : null}
    </span>
  );
}
