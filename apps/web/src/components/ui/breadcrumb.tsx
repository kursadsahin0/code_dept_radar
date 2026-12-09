import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type BreadcrumbItem = {
  label: ReactNode;
  /** Omit for the current page (last item). */
  href?: string | undefined;
  /** Optional leading visual (avatar, repo icon). */
  icon?: ReactNode | undefined;
};

/**
 * Location within the org → project → view hierarchy.
 * On narrow screens, middle items collapse so the first and current items stay visible.
 */
export function Breadcrumb({ items, className }: { items: readonly BreadcrumbItem[]; className?: string | undefined }) {
  return (
    <nav aria-label="Breadcrumb" className={cn('min-w-0', className)}>
      <ol className="flex min-w-0 items-center gap-1 text-label">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          const isMiddle = index > 0 && !isLast;
          return (
            <Fragment key={index}>
              <li className={cn('flex min-w-0 items-center', isMiddle && 'hidden md:flex')}>
                {item.href && !isLast ? (
                  <Link
                    href={item.href}
                    className="focus-ring flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 text-fg-muted transition-colors hover:text-fg"
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined} className="flex min-w-0 items-center gap-1.5 px-1 text-fg">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                )}
              </li>
              {isLast ? null : (
                <li aria-hidden className={cn('flex text-fg-disabled', isMiddle && 'hidden md:flex')}>
                  <ChevronRight className="size-3.5" />
                </li>
              )}
              {index === 0 && items.length > 2 ? (
                <li aria-hidden className="flex items-center gap-1 text-fg-subtle md:hidden">
                  <span>…</span>
                  <ChevronRight className="size-3.5 text-fg-disabled" />
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
