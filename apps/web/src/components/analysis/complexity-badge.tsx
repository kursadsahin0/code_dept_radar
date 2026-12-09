import { cn } from '@/lib/utils';

type ComplexityBadgeProps = {
  value: number;
  /** Rule threshold the value is compared against (project config). */
  threshold: number;
  kind?: 'cyclomatic' | 'cognitive' | undefined;
  className?: string | undefined;
};

/**
 * Complexity metric with its threshold context. The band is derived from how far the value exceeds
 * the threshold, matching the rule's severity scale (ANALYSIS_ENGINE_DESIGN §6.2).
 */
export function ComplexityBadge({ value, threshold, kind = 'cyclomatic', className }: ComplexityBadgeProps) {
  const ratio = threshold > 0 ? value / threshold : 0;
  const band =
    ratio <= 1
      ? { label: 'OK', dot: 'bg-success' }
      : ratio <= 2
        ? { label: 'Moderate', dot: 'bg-severity-medium' }
        : ratio <= 4
          ? { label: 'High', dot: 'bg-severity-high' }
          : { label: 'Very high', dot: 'bg-severity-critical' };
  const name = kind === 'cyclomatic' ? 'Cyclomatic' : 'Cognitive';

  return (
    <span
      title={`${name} complexity ${value} (threshold ${threshold}) · ${band.label}`}
      className={cn(
        'inline-flex h-5.5 items-center gap-1.5 rounded-xs border border-border bg-surface-sunken pr-1.5 pl-1.5 text-caption',
        className,
      )}
    >
      <span className={cn('size-1.5 rounded-full', band.dot)} aria-hidden />
      <span className="sr-only">
        {name} complexity {value}, threshold {threshold}, {band.label}
      </span>
      <span aria-hidden className="font-mono text-fg numeric">
        {value}
      </span>
      <span aria-hidden className="font-mono text-fg-subtle numeric">
        /{threshold}
      </span>
    </span>
  );
}
