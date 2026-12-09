import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/** Keyboard key hint. */
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-xs border border-border bg-surface-sunken px-1 font-sans text-micro text-fg-muted',
        className,
      )}
      {...props}
    />
  );
}
