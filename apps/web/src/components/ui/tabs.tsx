'use client';

import { Tabs as TabsPrimitive } from 'radix-ui';
import { createContext, use, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

type TabsVariant = 'underline' | 'segmented';
const VariantContext = createContext<TabsVariant>('underline');

export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-4', className)} {...props} />;
}

/**
 * `underline`: page-level navigation between views (Overview / Issues / Files).
 * `segmented`: compact switch between representations of the same data (Chart / Table).
 */
export function TabsList({
  className,
  variant = 'underline',
  ...props
}: ComponentProps<typeof TabsPrimitive.List> & { variant?: TabsVariant | undefined }) {
  return (
    <VariantContext value={variant}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant}
        className={cn(
          variant === 'underline'
            ? 'flex items-center gap-1 overflow-x-auto border-b border-border [scrollbar-width:none]'
            : 'inline-flex w-fit items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5',
          className,
        )}
        {...props}
      />
    </VariantContext>
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  const variant = use(VariantContext);
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'focus-ring-inset inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-label text-fg-muted',
        'transition-colors duration-(--duration-fast) hover:text-fg disabled:pointer-events-none disabled:opacity-50',
        "[&_svg:not([class*='size-'])]:size-4",
        variant === 'underline'
          ? [
              'relative h-(--control-lg) rounded-t-md px-2.5',
              'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-transparent after:transition-colors',
              'data-[state=active]:text-fg data-[state=active]:after:bg-accent',
            ]
          : [
              'h-(--control-sm) rounded-[calc(var(--radius-md)-2px)] px-2.5',
              'data-[state=active]:bg-surface-elevated data-[state=active]:text-fg data-[state=active]:shadow-sm',
            ],
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content data-slot="tabs-content" className={cn('focus-ring rounded-md', className)} {...props} />;
}
