import { LoaderCircle } from 'lucide-react';

import { cn } from '@/lib/utils';

type SpinnerProps = {
  /** Accessible label. Omit when the spinner sits inside an element that already announces busy state. */
  label?: string | undefined;
  className?: string | undefined;
};

/** Indeterminate activity indicator. Size follows the surrounding icon size (`size-4` default). */
export function Spinner({ label, className }: SpinnerProps) {
  return (
    <LoaderCircle
      className={cn('size-4 shrink-0 animate-spin text-current motion-safe-spin', className)}
      strokeWidth={2}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
