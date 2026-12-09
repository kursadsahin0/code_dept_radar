import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 border-t border-border-subtle py-10 first:border-t-0 first:pt-0">
      <div className="mb-6 flex max-w-prose flex-col gap-1">
        <h2 id={`${id}-title`} className="text-heading">
          {title}
        </h2>
        {description ? <p className="text-fg-muted">{description}</p> : null}
      </div>
      <div className="flex flex-col gap-8">{children}</div>
    </section>
  );
}

/** A labeled specimen block within a section. */
export function Specimen({
  title,
  children,
  className,
  surface = true,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  surface?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <h3 className="text-caption font-medium text-fg-subtle">{title}</h3>
      <div className={cn(surface && 'rounded-lg border border-border bg-surface p-5', className)}>{children}</div>
    </div>
  );
}

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-3', className)}>{children}</div>;
}
