'use client';

import { Label as LabelPrimitive } from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        'text-label text-fg select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

/** Props a Field passes to its control so label, description and error are wired for assistive tech. */
export type FieldControlProps = {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  'aria-required'?: true;
};

type FieldProps = {
  label: ReactNode;
  description?: ReactNode | undefined;
  /** Error message. When set, the control is marked `aria-invalid` and the message is announced. */
  error?: ReactNode | undefined;
  required?: boolean | undefined;
  /** Inline label to the right of the control (checkbox, switch). */
  orientation?: 'vertical' | 'horizontal' | undefined;
  className?: string | undefined;
  children: (control: FieldControlProps) => ReactNode;
};

/**
 * Form field layout: label, control, description, error.
 *
 * @example
 * <Field label="Project name" error={errors.name}>
 *   {(control) => <Input {...control} name="name" />}
 * </Field>
 */
export function Field({ label, description, error, required, orientation = 'vertical', className, children }: FieldProps) {
  const id = useId();
  const descriptionId = description ? `${id}-description` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [descriptionId, errorId].filter(Boolean).join(' ');

  const control: FieldControlProps = {
    id,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  };

  const labelNode = (
    <Label htmlFor={id}>
      {label}
      {required ? (
        <span className="ml-0.5 text-fg-subtle" aria-hidden>
          *
        </span>
      ) : null}
    </Label>
  );

  const meta = (
    <>
      {description ? (
        <p id={descriptionId} className="text-caption text-fg-muted">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-caption text-danger-text">
          {error}
        </p>
      ) : null}
    </>
  );

  if (orientation === 'horizontal') {
    return (
      <div className={cn('flex items-start gap-2.5', className)}>
        <div className="flex h-5 items-center">{children(control)}</div>
        <div className="flex flex-col gap-0.5">
          {labelNode}
          {meta}
        </div>
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {labelNode}
      {children(control)}
      {meta}
    </div>
  );
}
