import type { ReactNode } from 'react';

import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type MetricCardProps = {
  label: string;
  /** Pre-formatted primary value ("4d 3h", "1,284", "B"). */
  value: ReactNode;
  /** Unit or qualifier shown after the value ("issues", "of 100"). */
  unit?: string | undefined;
  /** Usually a <TrendIndicator />. */
  trend?: ReactNode | undefined;
  /** Usually a <Sparkline />. */
  chart?: ReactNode | undefined;
  /** One line of context ("Across 1,204 files", "vs. run #41"). */
  footnote?: ReactNode | undefined;
  loading?: boolean | undefined;
  className?: string | undefined;
};

/** Headline number tile. One metric per card; the label states exactly what is measured. */
export function MetricCard({ label, value, unit, trend, chart, footnote, loading = false, className }: MetricCardProps) {
  return (
    <section
      aria-busy={loading || undefined}
      className={cn('flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4', className)}
    >
      <h3 className="text-label font-normal text-fg-muted">{label}</h3>
      {loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-3 w-32" />
        </div>
      ) : (
        <>
          <div className="flex items-end justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <p className="flex items-baseline gap-1.5">
                <span className="text-title text-fg numeric">{value}</span>
                {unit ? <span className="text-label font-normal text-fg-subtle">{unit}</span> : null}
              </p>
              {trend}
            </div>
            {chart}
          </div>
          {footnote ? <p className="text-caption text-fg-subtle">{footnote}</p> : null}
        </>
      )}
    </section>
  );
}
