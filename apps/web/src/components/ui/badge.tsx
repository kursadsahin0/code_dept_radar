import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export const badgeVariants = cva(
  [
    'inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-xs border font-medium',
    "[&_svg:not([class*='size-'])]:size-3 [&_svg]:shrink-0",
  ],
  {
    variants: {
      tone: {
        neutral: 'border-border bg-surface-elevated text-fg-muted',
        accent: 'border-transparent bg-accent-subtle text-accent-text',
        success: 'border-transparent bg-success-subtle text-success-text',
        warning: 'border-transparent bg-warning-subtle text-warning-text',
        danger: 'border-transparent bg-danger-subtle text-danger-text',
        outline: 'border-border bg-transparent text-fg-muted',
      },
      size: {
        sm: 'h-4.5 px-1.5 text-micro',
        md: 'h-5.5 px-2 text-caption',
      },
    },
    defaultVariants: { tone: 'neutral', size: 'md' },
  },
);

type BadgeProps = ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & {
    /** Leading status dot in the badge's text color. */
    dot?: boolean | undefined;
  };

/** Compact, non-interactive label for status, counts and attributes. */
export function Badge({ className, tone, size, dot = false, children, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {dot ? <span className="size-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}
