import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export type TableDensity = 'compact' | 'default' | 'comfortable';

type TableProps = ComponentProps<'table'> & {
  density?: TableDensity | undefined;
  /** Accessible name for the scroll region when the table overflows horizontally. */
  label?: string | undefined;
};

/**
 * Data table. Density is set once on the table and read by rows via `group-data-[density]`.
 * The wrapper scrolls horizontally on narrow screens instead of squashing columns.
 */
export function Table({ className, density = 'default', label, ...props }: TableProps) {
  return (
    <div
      className="relative w-full overflow-x-auto rounded-lg border border-border bg-surface"
      role={label ? 'region' : undefined}
      aria-label={label}
      tabIndex={label ? 0 : undefined}
    >
      <table
        data-slot="table"
        data-density={density}
        className={cn('group/table w-full caption-bottom border-collapse text-label', className)}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('sticky top-0 z-10 bg-surface [&_tr]:border-b [&_tr]:border-border', className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableRow({
  className,
  interactive = false,
  ...props
}: ComponentProps<'tr'> & { interactive?: boolean | undefined }) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'border-b border-border-subtle transition-colors duration-(--duration-fast)',
        'data-[state=selected]:bg-surface-active',
        interactive && 'cursor-pointer hover:bg-surface-hover focus-within:bg-surface-hover',
        className,
      )}
      {...props}
    />
  );
}

const cellPadding =
  'px-3 first:pl-4 last:pr-4 group-data-[density=compact]/table:h-(--row-compact) group-data-[density=default]/table:h-(--row-default) group-data-[density=comfortable]/table:h-(--row-comfortable)';

type SortDirection = 'asc' | 'desc' | false;

type TableHeadProps = ComponentProps<'th'> & {
  /** Makes the header a sort button. `false` = sortable but not active. */
  sort?: SortDirection | undefined;
  onSort?: (() => void) | undefined;
  align?: 'left' | 'right' | undefined;
};

export function TableHead({ className, sort, onSort, align = 'left', children, ...props }: TableHeadProps) {
  const sortable = sort !== undefined;
  const ariaSort = sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : sortable ? 'none' : undefined;
  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={cn(
        cellPadding,
        'h-(--row-compact)! whitespace-nowrap text-caption font-medium text-fg-subtle',
        align === 'right' ? 'text-right' : 'text-left',
        className,
      )}
      {...props}
    >
      {sortable ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            'focus-ring -mx-1 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 hover:text-fg',
            sort && 'text-fg',
            align === 'right' && 'flex-row-reverse',
          )}
        >
          {children}
          {sort === 'asc' ? (
            <ArrowUp className="size-3" aria-hidden />
          ) : sort === 'desc' ? (
            <ArrowDown className="size-3" aria-hidden />
          ) : (
            <ChevronsUpDown className="size-3 opacity-60" aria-hidden />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

export function TableCell({
  className,
  align = 'left',
  ...props
}: ComponentProps<'td'> & { align?: 'left' | 'right' | undefined }) {
  return (
    <td
      className={cn(cellPadding, 'py-1.5 align-middle text-fg', align === 'right' && 'text-right numeric', className)}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: ComponentProps<'caption'>) {
  return <caption className={cn('px-4 py-3 text-left text-caption text-fg-muted', className)} {...props} />;
}
