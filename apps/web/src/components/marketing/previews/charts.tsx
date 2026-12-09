import { useId } from 'react';

import { SEVERITY_META } from '@/components/analysis/meta';
import { SeverityIcon } from '@/components/analysis/severity';
import { formatInteger } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Severity } from '@cdr/shared/domain';
import { getI18n } from '@/lib/i18n/server';

/* Static SVG charts for marketing previews. Server-rendered, no chart library. */

type TrendPoint = { label: string; score: number };

/** Area chart of the health score with a soft gradient fill and recessive grid. */
export function TrendAreaChart({ data, height = 180, className }: { data: readonly TrendPoint[]; height?: number; className?: string | undefined }) {
  const gradientId = useId();
  const width = 600;
  const padL = 28;
  const padR = 8;
  const padT = 10;
  const padB = 22;
  const min = 40;
  const max = 100;
  const ticks = [40, 60, 80, 100];
  const x = (i: number) => padL + (i / Math.max(1, data.length - 1)) * (width - padL - padR);
  const y = (v: number) => padT + (1 - (v - min) / (max - min)) * (height - padT - padB);
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.score).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1).toFixed(1)},${height - padB} L${padL},${height - padB} Z`;
  const last = data[data.length - 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={cn('h-auto w-full overflow-visible', className)} aria-hidden>
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" className="[stop-color:var(--color-accent)] [stop-opacity:0.32]" />
          <stop offset="100%" className="[stop-color:var(--color-accent)] [stop-opacity:0]" />
        </linearGradient>
      </defs>
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={padL} x2={width - padR} y1={y(tick)} y2={y(tick)} className="stroke-border-subtle" strokeDasharray="2 4" />
          <text x={padL - 8} y={y(tick) + 3} textAnchor="end" className="fill-fg-subtle text-[10px]">
            {tick}
          </text>
        </g>
      ))}
      {data.map((d, i) => (
        <text key={d.label} x={x(i)} y={height - 6} textAnchor="middle" className="fill-fg-subtle text-[10px]">
          {d.label}
        </text>
      ))}
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" className="stroke-accent" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {last ? (
        <g>
          <circle cx={x(data.length - 1)} cy={y(last.score)} r={6} className="fill-accent/20" />
          <circle cx={x(data.length - 1)} cy={y(last.score)} r={3.5} className="fill-accent stroke-surface" strokeWidth={2} />
        </g>
      ) : null}
    </svg>
  );
}

/** Stacked severity bar with a labeled legend below (identity never by color alone). */
export async function SeverityDistribution({ data, className }: { data: readonly { severity: Severity; count: number }[]; className?: string | undefined }) {
  const { t, f } = await getI18n();
  const total = data.reduce((sum, d) => sum + d.count, 0) || 1;
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
        {data.map((d) => (
          <div key={d.severity} className={cn('h-full first:rounded-l-full last:rounded-r-full', SEVERITY_META[d.severity].bg)} style={{ width: `${(d.count / total) * 100}%` }} />
        ))}
      </div>
      <ul className="grid grid-cols-1 gap-1.5">
        {data.map((d) => (
          <li key={d.severity} className="flex items-center gap-2 text-caption">
            <SeverityIcon severity={d.severity} />
            <span className="text-fg-muted">{t(SEVERITY_META[d.severity].label)}</span>
            <span className="numeric ml-auto text-fg">{f.formatInteger(d.count)}</span>
            <span className="numeric w-9 text-right text-fg-subtle">{Math.round((d.count / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Function count per complexity band; bands above the threshold are marked with a second color and a label. */
export async function ComplexityHistogram({ data, className }: { data: readonly { band: string; functions: number; over: boolean }[]; className?: string | undefined }) {
  const { t } = await getI18n();
  const max = Math.max(...data.map((d) => d.functions), 1);
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div className="flex h-28 items-end gap-2">
        {data.map((d) => {
          const pct = Math.max(4, Math.sqrt(d.functions / max) * 100);
          return (
            <div key={d.band} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="numeric text-micro text-fg-muted">{formatInteger(d.functions)}</span>
              <div className={cn('w-full rounded-t-[4px]', d.over ? 'bg-severity-high' : 'bg-chart-1')} style={{ height: `${pct}%` }} />
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 border-t border-border-subtle pt-1.5">
        {data.map((d) => (
          <span key={d.band} className="flex-1 text-center text-micro text-fg-subtle">
            {d.band}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-micro text-fg-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-xs bg-chart-1" /> {t('Within threshold')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-xs bg-severity-high" /> {t('Above threshold (10)')}
        </span>
        <span className="text-fg-subtle">{t('Bar height: square-root scale')}</span>
      </div>
    </div>
  );
}

/** Row with an inline progress bar, as in ranked lists (files, categories). */
export function BarRow({ label, value, max, display, mono = false }: { label: string; value: number; max: number; display: string; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1 py-1.5">
      <div className="flex items-center justify-between gap-3 text-caption">
        <span className={cn('truncate text-fg-muted', mono && 'font-mono text-micro')}>{label}</span>
        <span className="numeric shrink-0 text-fg">{display}</span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-chart-track">
        <div className="h-full rounded-full bg-accent" style={{ width: `${(value / max) * 100}%` }} />
      </div>
    </div>
  );
}
