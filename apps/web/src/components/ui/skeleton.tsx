import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Placeholder for content that is loading. Match the size of the real content to avoid layout shift.
 * Decorative only: the loading region itself should carry `aria-busy="true"`.
 */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn(
        'rounded-md bg-surface-hover',
        'bg-[linear-gradient(90deg,transparent_0%,var(--color-surface-active)_50%,transparent_100%)] bg-size-[200%_100%] bg-no-repeat animate-shimmer',
        className,
      )}
      {...props}
    />
  );
}

/** Skeleton lines that mimic a paragraph. */
export function SkeletonText({ lines = 3, className }: { lines?: number | undefined; className?: string | undefined }) {
  return (
    <div className={cn('flex flex-col gap-2', className)} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3', i === lines - 1 ? 'w-3/5' : 'w-full')} />
      ))}
    </div>
  );
}
