import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const TONE = {
  green: 'bg-success text-fg-on-status',
  yellow: 'bg-warning text-fg-on-status',
  violet: 'bg-accent text-fg-on-status',
  orange: 'bg-accent-solid text-fg-on-status',
} as const;

/** KPI tile: colored icon chip, label, and a single headline value. */
export function StatTile({
  label,
  value,
  unit,
  trend,
  hint,
  footer,
  icon,
  tone = 'violet',
}: {
  label: string;
  value: ReactNode;
  /** Qualifier after the value ("/ 100"). */
  unit?: string;
  /** Usually a <TrendIndicator /> with its comparison label. */
  trend?: ReactNode;
  hint?: ReactNode;
  /** Link or control pinned to the bottom of the tile. */
  footer?: ReactNode;
  icon?: ReactNode;
  tone?: keyof typeof TONE;
}) {
  return (
    <Card className="gap-3 p-4">
      {icon ? (
        <span className={cn('flex size-8 items-center justify-center rounded-md [&_svg]:size-4', TONE[tone])} aria-hidden>
          {icon}
        </span>
      ) : null}
      <div className="flex flex-col gap-1">
        <p className="text-caption text-fg-muted">{label}</p>
        <p className="flex items-baseline gap-1.5">
          <span className="numeric text-title font-medium text-fg">{value}</span>
          {unit ? <span className="text-label text-fg-subtle">{unit}</span> : null}
        </p>
        {trend ? <div className="flex flex-wrap items-center gap-x-1.5 text-caption text-fg-subtle">{trend}</div> : null}
        {hint ? <p className="text-caption text-fg-subtle">{hint}</p> : null}
      </div>
      {footer ? <div className="mt-auto pt-1">{footer}</div> : null}
    </Card>
  );
}
