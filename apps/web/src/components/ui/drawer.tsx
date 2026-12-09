'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';
import { DialogOverlay } from './dialog';
import { useI18n } from '@/lib/i18n/client';
import { IconButton } from './icon-button';

/**
 * Side panel for contextual detail (issue detail, filters, run logs) without leaving the page.
 * Built on the Dialog primitive: focus is trapped, Esc closes, focus returns to the trigger.
 */
export const Drawer = DialogPrimitive.Root;
export const DrawerTrigger = DialogPrimitive.Trigger;
export const DrawerClose = DialogPrimitive.Close;

const drawerVariants = cva(
  'fixed z-50 flex flex-col border-border bg-surface-elevated text-fg shadow-dialog outline-none',
  {
    variants: {
      side: {
        /** Right on ≥ sm; becomes a bottom sheet on phones. */
        right: [
          'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl border-t',
          'data-[state=open]:animate-sheet-in-bottom data-[state=closed]:animate-sheet-out-bottom',
          'sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-full sm:rounded-none sm:border-t-0 sm:border-l',
          'sm:data-[state=open]:animate-sheet-in-right sm:data-[state=closed]:animate-sheet-out-right',
        ],
        /** Navigation drawer: slides in from the left at every size. */
        left: [
          'inset-y-0 left-0 w-[min(18rem,85vw)] border-r',
          'data-[state=open]:animate-sheet-in-left data-[state=closed]:animate-sheet-out-left',
        ],
        bottom: [
          'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl border-t',
          'data-[state=open]:animate-sheet-in-bottom data-[state=closed]:animate-sheet-out-bottom',
        ],
      },
      size: {
        sm: 'sm:max-w-sm',
        md: 'sm:max-w-dialog-md',
        lg: 'sm:max-w-dialog-lg',
      },
    },
    defaultVariants: { side: 'right', size: 'md' },
  },
);

type DrawerContentProps = ComponentProps<typeof DialogPrimitive.Content> & VariantProps<typeof drawerVariants>;

export function DrawerContent({ className, side, size, children, ...props }: DrawerContentProps) {
  const { t } = useI18n();
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content data-slot="drawer-content" className={cn(drawerVariants({ side, size }), className)} {...props}>
        {/* Grab handle signals the sheet on touch layouts. */}
        {side === 'left' ? null : <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border-strong sm:hidden" aria-hidden />}
        {children}
        <DialogPrimitive.Close asChild>
          <IconButton label={t('Close')} icon={<X />} size="sm" className="absolute top-3 right-3" showTooltip={false} />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DrawerHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1 border-b border-border-subtle px-5 py-4 pr-12', className)} {...props} />;
}

export function DrawerBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex-1 overflow-y-auto px-5 py-4', className)} {...props} />;
}

export function DrawerFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex gap-2 border-t border-border-subtle px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-end', className)} {...props} />;
}

export function DrawerTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('text-subheading text-fg', className)} {...props} />;
}

export function DrawerDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-body text-fg-muted', className)} {...props} />;
}
