'use client';

import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/** On/off setting that takes effect immediately. Use a Checkbox inside forms that are submitted. */
export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer focus-ring relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent',
        'bg-border-strong transition-colors duration-(--duration-base) ease-(--ease-standard)',
        'data-[state=checked]:bg-accent-solid disabled:cursor-not-allowed disabled:opacity-50',
        'after:absolute after:-inset-2 after:content-[""]',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'pointer-events-none block size-3.5 rounded-full bg-fg-on-accent shadow-sm',
          'translate-x-0.5 transition-transform duration-(--duration-base) ease-(--ease-standard) data-[state=checked]:translate-x-[0.875rem]',
        )}
      />
    </SwitchPrimitive.Root>
  );
}
