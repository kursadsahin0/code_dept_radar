import { GripVertical } from 'lucide-react';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Bordered container on the `surface` layer. Cards group related content; they are not decoration —
 * prefer plain sections with headings when there is only one group on screen.
 */
export function Card({
  className,
  interactive = false,
  ...props
}: ComponentProps<'div'> & { interactive?: boolean | undefined }) {
  return (
    <div
      data-slot="card"
      className={cn(
        'flex flex-col rounded-lg border border-border bg-linear-to-b from-surface-elevated to-surface shadow-card',
        interactive &&
          'transition-colors duration-(--duration-fast) hover:border-border-strong hover:bg-surface-hover has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn('grid grid-cols-[1fr_auto] items-start gap-x-3 gap-y-1 px-5 pt-5 pb-3', className)}
      {...props}
    />
  );
}

export function CardTitle({ className, children }: Pick<ComponentProps<'h3'>, 'className' | 'children'>) {
  return (
    <h3 data-slot="card-title" className={cn('flex items-center gap-2 text-subheading font-medium text-fg', className)}>
      <GripVertical className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
      <span className="min-w-0 truncate">{children}</span>
    </h3>
  );
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('col-start-1 text-label font-normal text-fg-muted', className)} {...props} />;
}

/** Top-right slot of the header (menu, link, toggle). */
export function CardAction({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-action" className={cn('col-start-2 row-span-2 row-start-1 self-center', className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('px-5 pb-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-footer"
      className={cn('mt-auto flex items-center gap-2 border-t border-border-subtle px-5 py-3 text-caption text-fg-muted', className)}
      {...props}
    />
  );
}
