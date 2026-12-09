import { cn } from '@/lib/utils';

type ProgressProps = {
  /** 0–100. Omit for indeterminate progress (unknown duration). */
  value?: number | undefined;
  /** Accessible name, e.g. "Analysis progress". */
  label: string;
  tone?: 'accent' | 'success' | 'warning' | 'danger' | undefined;
  size?: 'sm' | 'md' | undefined;
  className?: string | undefined;
};

const TONE = {
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
} as const;

/** Linear progress bar. Determinate when `value` is given, otherwise an indeterminate sweep. */
export function Progress({ value, label, tone = 'accent', size = 'sm', className }: ProgressProps) {
  const determinate = value !== undefined;
  const clamped = determinate ? Math.min(100, Math.max(0, value)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      aria-valuenow={determinate ? Math.round(clamped) : undefined}
      className={cn('relative w-full overflow-hidden rounded-full bg-chart-track', size === 'sm' ? 'h-1' : 'h-1.5', className)}
    >
      {determinate ? (
        <div
          className={cn('h-full rounded-full transition-[width] duration-(--duration-slow) ease-(--ease-standard)', TONE[tone])}
          style={{ width: `${clamped}%` }}
        />
      ) : (
        <div className={cn('absolute inset-y-0 w-2/5 animate-indeterminate rounded-full', TONE[tone])} />
      )}
    </div>
  );
}
