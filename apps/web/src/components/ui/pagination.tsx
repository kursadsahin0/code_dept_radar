import { ChevronLeft, ChevronRight } from 'lucide-react';

import { formatInteger } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from './button';

type CursorPaginationProps = {
  /** 1-based index of the first item on this page. */
  from: number;
  /** 1-based index of the last item on this page. */
  to: number;
  /** Total count, when known. Cursor APIs may not provide it. */
  total?: number | undefined;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  className?: string | undefined;
};

/**
 * Pagination for cursor-based lists (the API's default — see API_DESIGN §2.4).
 * Shows the visible range instead of page numbers, which cursor APIs can't provide reliably.
 */
export function Pagination({ from, to, total, hasPrevious, hasNext, onPrevious, onNext, className }: CursorPaginationProps) {
  return (
    <nav aria-label="Pagination" className={cn('flex items-center justify-between gap-3', className)}>
      <p className="text-caption text-fg-muted numeric" aria-live="polite">
        {to === 0 ? (
          'No results'
        ) : (
          <>
            <span className="text-fg">
              {formatInteger(from)}–{formatInteger(to)}
            </span>
            {total !== undefined ? <> of {formatInteger(total)}</> : null}
          </>
        )}
      </p>
      <div className="flex items-center gap-1">
        <Button size="sm" variant="secondary" onClick={onPrevious} disabled={!hasPrevious} aria-label="Previous page">
          <ChevronLeft aria-hidden />
          <span className="hidden sm:inline">Previous</span>
        </Button>
        <Button size="sm" variant="secondary" onClick={onNext} disabled={!hasNext} aria-label="Next page">
          <span className="hidden sm:inline">Next</span>
          <ChevronRight aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
