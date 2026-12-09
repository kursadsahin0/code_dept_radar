'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';
import { IconButton } from './icon-button';
import { useI18n } from '@/lib/i18n/client';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-bg/70 backdrop-blur-[2px]',
        'data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out',
        className,
      )}
      {...props}
    />
  );
}

const dialogContentVariants = cva(
  [
    'fixed z-50 flex flex-col overflow-hidden border border-border bg-surface-elevated text-fg shadow-dialog outline-none',
    // Mobile: bottom sheet-like full width; ≥ sm: centered card.
    'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl',
    'sm:inset-x-auto sm:bottom-auto sm:top-[12vh] sm:left-1/2 sm:max-h-[76vh] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:rounded-xl',
    'data-[state=open]:animate-sheet-in-bottom data-[state=closed]:animate-sheet-out-bottom',
    'sm:data-[state=open]:animate-pop-in sm:data-[state=closed]:animate-pop-out',
  ],
  {
    variants: {
      size: {
        sm: 'sm:max-w-dialog-sm',
        md: 'sm:max-w-dialog-md',
        lg: 'sm:max-w-dialog-lg',
        xl: 'sm:max-w-dialog-xl',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

type DialogContentProps = ComponentProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof dialogContentVariants> & {
    /** Hide the corner close button (e.g. for confirmations with explicit buttons). */
    hideClose?: boolean | undefined;
  };

export function DialogContent({ className, size, hideClose = false, children, ...props }: DialogContentProps) {
  const { t } = useI18n();
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(dialogContentVariants({ size }), className)}
        {...props}
      >
        {children}
        {hideClose ? null : (
          <DialogPrimitive.Close asChild>
            <IconButton label={t('Close')} icon={<X />} size="sm" className="absolute top-3 right-3" showTooltip={false} />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1 px-5 pt-5 pb-3 pr-12', className)} {...props} />;
}

export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex-1 overflow-y-auto px-5 py-2', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'mt-2 flex flex-col-reverse gap-2 border-t border-border-subtle bg-surface px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('text-subheading text-fg', className)} {...props} />;
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-body text-fg-muted', className)} {...props} />;
}
