import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { getI18n } from '@/lib/i18n/server';

/** Previous/next links of a server-paged list, with the visible range. */
export async function LinkPager({ page, pageCount, pageSize, total, shown, hrefOf, label }: { page: number; pageCount: number; pageSize: number; total: number; shown: number; hrefOf: (page: number) => string; label: string }) {
  const { t, f } = await getI18n();
  if (total === 0) return null;
  const first = (page - 1) * pageSize + 1;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3">
      <p className="numeric text-caption text-fg-muted">
        <span className="text-fg">
          {f.formatInteger(first)}–{f.formatInteger(first + shown - 1)}
        </span>{' '}
        / {f.formatInteger(total)}
      </p>
      <div className="flex items-center gap-1">
        {page > 1 ? (
          <Button asChild size="sm">
            <Link href={hrefOf(page - 1)} scroll={false} rel="prev">
              <ChevronLeft aria-hidden /> {t('Previous')}
            </Link>
          </Button>
        ) : (
          <Button size="sm" disabled>
            <ChevronLeft aria-hidden /> {t('Previous')}
          </Button>
        )}
        {page < pageCount ? (
          <Button asChild size="sm">
            <Link href={hrefOf(page + 1)} scroll={false} rel="next">
              {t('Next')} <ChevronRight aria-hidden />
            </Link>
          </Button>
        ) : (
          <Button size="sm" disabled>
            {t('Next')} <ChevronRight aria-hidden />
          </Button>
        )}
      </div>
    </nav>
  );
}
