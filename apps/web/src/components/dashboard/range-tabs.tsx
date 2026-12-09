import Link from 'next/link';

import { cn } from '@/lib/utils';
import { DEFAULT_RANGE, RANGE_KEYS, RANGE_LABEL, type RangeKey } from '@/modules/dashboard/score';
import { getI18n } from '@/lib/i18n/server';

const SHORT: Record<RangeKey, string> = { '7d': '7D', '30d': '30D', '90d': '90D', all: 'All' }; // translated at render

/** Date range selector. Plain links (no client JavaScript): the range lives in the URL. */
export async function RangeTabs({ active }: { active: RangeKey }) {
  const { t } = await getI18n();
  return (
    <nav aria-label={t('Date range')} className="flex h-(--control-md) items-center gap-0.5 rounded-md border border-border bg-surface-sunken p-0.5">
      {RANGE_KEYS.map((key) => (
        <Link
          key={key}
          href={key === DEFAULT_RANGE ? '/dashboard' : `/dashboard?range=${key}`}
          aria-current={key === active ? 'page' : undefined}
          aria-label={t(RANGE_LABEL[key])}
          title={t(RANGE_LABEL[key])}
          scroll={false}
          className={cn(
            'focus-ring flex h-full min-w-10 items-center justify-center rounded-sm px-2.5 text-caption font-medium transition-colors',
            key === active ? 'bg-surface-active text-fg shadow-xs' : 'text-fg-muted hover:text-fg',
          )}
        >
          {t(SHORT[key])}
        </Link>
      ))}
    </nav>
  );
}
