import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { SEVERITY_META } from '@/components/analysis/meta';
import { SeverityIcon } from '@/components/analysis/severity';
import type { SeverityCounts } from '@/modules/dashboard/score';
import { getI18n } from '@/lib/i18n/server';

const ROWS = [
  { key: 'critical', severity: 'CRITICAL' },
  { key: 'high', severity: 'HIGH' },
  { key: 'medium', severity: 'MEDIUM' },
  { key: 'low', severity: 'LOW' },
] as const;

/** Unresolved issues by severity. Every row links to the issue list filtered to that severity. */
export async function SeverityDistribution({ counts }: { counts: SeverityCounts }) {
  const { t, f } = await getI18n();
  const { formatInteger, formatPercent } = f;
  const total = ROWS.reduce((sum, r) => sum + counts[r.key], 0);
  const max = Math.max(1, ...ROWS.map((r) => counts[r.key]));
  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col gap-1">
        {ROWS.map(({ key, severity }) => {
          const meta = SEVERITY_META[severity];
          const count = counts[key];
          return (
            <li key={key}>
              <Link
                href={`/issues?severity=${severity}`}
                aria-label={t('{severity}: {count} unresolved issues. View them.', { severity: t(meta.label), count: formatInteger(count) })}
                className="focus-ring group grid grid-cols-[5.5rem_1fr_auto_auto] items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-surface-hover"
              >
                <span className="flex items-center gap-1.5 text-label text-fg">
                  <SeverityIcon severity={severity} />
                  {t(meta.label)}
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-chart-track" aria-hidden>
                  <span className={`block h-full rounded-full ${meta.bg}`} style={{ width: `${(count / max) * 100}%` }} />
                </span>
                <span className="numeric min-w-16 text-right text-label text-fg">
                  {formatInteger(count)}
                  <span className="ml-1.5 text-caption text-fg-subtle">{formatPercent(total > 0 ? count / total : 0, 0)}</span>
                </span>
                <ChevronRight className="size-3.5 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
      {counts.info > 0 ? <p className="px-2 pt-1 text-caption text-fg-subtle">{t('Plus {count} informational findings (weight 0, not charted).', { count: formatInteger(counts.info) })}</p> : null}
    </div>
  );
}
