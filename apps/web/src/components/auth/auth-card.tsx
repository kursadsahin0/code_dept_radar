import type { ReactNode } from 'react';

import { LogoMark } from '@/components/marketing/logo';
import { cn } from '@/lib/utils';

/**
 * Card wrapper used by the auth pages. Width is set here so pages can lay out a wider split view.
 * `brand` adds the product mark and a thin accent rule at the top of the card.
 */
export function AuthCard({
  title,
  description,
  children,
  footer,
  brand,
  brandLabel,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  brand?: boolean;
  brandLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto flex w-full max-w-sm flex-col gap-6", className)}>
      <div className="relative overflow-hidden rounded-xl border border-border bg-surface/90 p-6 shadow-dialog backdrop-blur sm:p-7">
        {brand ? <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-linear-to-r from-accent-solid via-accent to-accent-hover" /> : null}
        {brand ? (
          <div className="mb-5 flex items-center gap-2.5">
            <LogoMark className="size-7" />
            <span className="text-label font-medium text-fg">{brandLabel ?? 'Code Debt Radar'}</span>
          </div>
        ) : null}
        <h1 className="text-heading text-fg">{title}</h1>
        {description ? <p className="mt-1.5 text-label font-normal text-fg-muted">{description}</p> : null}
        <div className="mt-6">{children}</div>
      </div>
      {footer ? <p className="text-center text-label font-normal text-fg-muted">{footer}</p> : null}
    </div>
  );
}
