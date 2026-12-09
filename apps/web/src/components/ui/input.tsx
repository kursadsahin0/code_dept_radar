import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** Shared field styling for Input, Textarea and Select triggers. */
export const fieldBase = cn(
  'w-full min-w-0 rounded-md border border-border bg-surface-sunken text-body text-fg shadow-xs',
  'placeholder:text-fg-subtle',
  'transition-[border-color,box-shadow] duration-(--duration-fast) ease-(--ease-standard)',
  'hover:border-border-strong',
  'outline-none focus-visible:border-accent focus-visible:ring-3 focus-visible:ring-accent/25',
  'aria-invalid:border-danger aria-invalid:focus-visible:ring-danger/25',
  'disabled:cursor-not-allowed disabled:opacity-50 read-only:bg-surface',
);

type InputProps = ComponentProps<'input'> & {
  /** Icon or text rendered inside the left edge (e.g. a search icon). */
  leading?: ReactNode | undefined;
  /** Element rendered inside the right edge (e.g. a clear button or kbd hint). */
  trailing?: ReactNode | undefined;
};

export function Input({ className, type = 'text', leading, trailing, ...props }: InputProps) {
  const input = (
    <input
      data-slot="input"
      type={type}
      className={cn(
        fieldBase,
        'h-(--control-md) px-2.5 file:mr-2 file:border-0 file:bg-transparent file:text-label file:text-fg',
        leading ? 'pl-8' : null,
        trailing ? 'pr-9' : null,
        className,
      )}
      {...props}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <div className="relative w-full">
      {leading ? (
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-fg-subtle [&_svg]:size-4">
          {leading}
        </span>
      ) : null}
      {input}
      {trailing ? <span className="absolute inset-y-0 right-1.5 flex items-center">{trailing}</span> : null}
    </div>
  );
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldBase, 'field-sizing-content min-h-20 resize-y px-2.5 py-2', className)}
      {...props}
    />
  );
}
