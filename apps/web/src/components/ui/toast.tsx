'use client';

import { CircleCheck, CircleX, Info, TriangleExclamationPoint } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Toaster as SonnerToaster, toast } from 'sonner';

import { Spinner } from './spinner';

/**
 * Toasts confirm the result of an action the user just took ("Project created").
 * They are not used for errors that need action — use inline errors or an ErrorState.
 *
 * Usage: `toast.success('Analysis queued')`, `toast.error('Could not save')`, `toast.promise(...)`.
 */
export { toast };

export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <SonnerToaster
      theme={resolvedTheme === 'light' ? 'light' : 'dark'}
      position="bottom-right"
      gap={8}
      visibleToasts={4}
      icons={{
        success: <CircleCheck className="size-4 text-success-text" />,
        error: <CircleX className="size-4 text-danger-text" />,
        warning: <TriangleExclamationPoint className="size-4 text-warning-text" />,
        info: <Info className="size-4 text-accent-text" />,
        loading: <Spinner className="text-fg-muted" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'group flex w-full items-start gap-2.5 rounded-lg border border-border bg-surface-elevated p-3 pr-8 text-fg shadow-overlay sm:w-90',
          title: 'text-label text-fg',
          description: 'mt-0.5 text-caption text-fg-muted',
          icon: 'mt-px flex size-4 shrink-0 items-center justify-center',
          content: 'flex min-w-0 flex-1 flex-col',
          actionButton:
            'focus-ring ml-auto h-(--control-xs) shrink-0 cursor-pointer rounded-md bg-accent-solid px-2 text-caption font-medium text-fg-on-accent hover:bg-accent-solid-hover',
          cancelButton:
            'focus-ring h-(--control-xs) shrink-0 cursor-pointer rounded-md px-2 text-caption text-fg-muted hover:bg-surface-hover',
          closeButton:
            'focus-ring absolute! top-2.5! right-2! left-auto! size-5! transform-none! cursor-pointer rounded-sm! border-0! bg-transparent! text-fg-subtle! hover:text-fg!',
        },
      }}
      closeButton
    />
  );
}
