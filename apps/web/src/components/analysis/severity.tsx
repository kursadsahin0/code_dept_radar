'use client';

import type { Severity } from '@cdr/shared/domain';

import { cn } from '@/lib/utils';
import { SEVERITY_META } from './meta';
import { useI18n } from '@/lib/i18n/client';

/**
 * Severity glyph: four ascending bars, filled up to the severity level.
 * Encodes severity by shape (bar count) as well as color, so it survives color-blindness and grayscale.
 * CRITICAL fills all four bars; INFO shows none filled.
 */
export function SeverityIcon({ severity, className }: { severity: Severity; className?: string | undefined }) {
  const { level, text } = SEVERITY_META[severity];
  return (
    <svg viewBox="0 0 16 16" className={cn('size-4 shrink-0', text, className)} aria-hidden focusable="false">
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={1.5 + i * 3.5}
          y={11 - i * 3}
          width={2.5}
          height={3 + i * 3}
          rx={0.75}
          className={i < level ? 'fill-current' : 'fill-border-strong'}
        />
      ))}
    </svg>
  );
}

type SeverityBadgeProps = {
  severity: Severity;
  /** `full` shows icon + label; `icon` shows only the glyph (label becomes the accessible name). */
  display?: 'full' | 'icon' | undefined;
  className?: string | undefined;
};

/** Severity indicator for tables, lists and detail headers. */
export function SeverityBadge({ severity, display = 'full', className }: SeverityBadgeProps) {
  const { t } = useI18n();
  const label = t(SEVERITY_META[severity].label);
  if (display === 'icon') {
    return (
      <span role="img" aria-label={t('Severity: {label}', { label })} title={label} className={cn('inline-flex', className)}>
        <SeverityIcon severity={severity} />
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-label text-fg', className)}>
      <SeverityIcon severity={severity} />
      <span>{label}</span>
    </span>
  );
}
