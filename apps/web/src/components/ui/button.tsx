import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';
import { Spinner } from './spinner';

export const buttonVariants = cva(
  [
    'focus-ring relative inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md',
    'text-label transition-[background-color,border-color,color,box-shadow] duration-(--duration-fast) ease-(--ease-standard)',
    'disabled:pointer-events-none disabled:not-aria-busy:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
    "[&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        /** One per view: the main action. */
        primary:
          'bg-accent-solid text-fg-on-accent shadow-xs hover:bg-accent-solid-hover active:bg-accent-solid-hover active:shadow-none',
        /** Default for most actions. */
        secondary:
          'border border-border bg-surface-elevated text-fg shadow-xs hover:border-border-strong hover:bg-surface-hover active:bg-surface-active',
        /** Toolbar and low-emphasis actions. */
        ghost: 'text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active',
        /** Irreversible actions, always behind a confirmation. */
        danger: 'bg-danger-solid text-fg-on-accent shadow-xs hover:bg-danger-solid-hover active:bg-danger-solid-hover',
        /** Inline text action. */
        link: 'h-auto rounded-xs px-0 text-accent-text underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-(--control-xs) px-2 text-caption [&_svg:not([class*=size-])]:size-3.5',
        sm: 'h-(--control-sm) px-2.5',
        md: 'h-(--control-md) px-3',
        lg: 'h-(--control-lg) px-4 text-body font-medium',
        'icon-xs': 'size-(--control-xs) [&_svg:not([class*=size-])]:size-3.5',
        'icon-sm': 'size-(--control-sm)',
        'icon-md': 'size-(--control-md)',
        'icon-lg': 'size-(--control-lg) [&_svg:not([class*=size-])]:size-5',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0' }],
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    /** Render the child element (e.g. `<Link>`) with button styling. */
    asChild?: boolean | undefined;
    /** Shows a spinner, keeps the width stable, and disables interaction. */
    loading?: boolean | undefined;
  };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);

  if (asChild) {
    return (
      <Slot.Root data-slot="button" className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      data-slot="button"
      type={type ?? 'button'}
      className={classes}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <>
          <span className="invisible inline-flex items-center gap-1.5">{children}</span>
          <span className="absolute inset-0 inline-flex items-center justify-center">
            <Spinner />
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
