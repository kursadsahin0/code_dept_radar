'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { useI18n } from '@/lib/i18n/client';

/*
 * The time-series chart of the analytics page. One point per analysis, in order — never one per
 * day — so a period without analyses is a gap between two points and not a run of zeros. A value
 * that was not measured is null and leaves a gap in its line.
 *
 * The component only draws: every number is calculated on the server from stored analysis rows.
 * Colors are design tokens (CSS variables).
 */

export type ChartUnit = 'integer' | 'decimal' | 'percent' | 'effort' | 'score';
export type ChartSeries = { key: string; label: string; color: string; kind: 'line' | 'area' | 'bar'; stack?: string | undefined; dashed?: boolean | undefined };
export type ChartPoint = {
  id: string;
  number: number;
  /** ISO completion time of the analysis. */
  date: string;
  /** Where a click on the point leads (the analysis). */
  href?: string | undefined;
  /** Extra line in the tooltip, e.g. "Baseline". */
  note?: string | undefined;
  values: Record<string, number | null>;
};
/** A vertical line at an analysis, for a change of methodology, rules or parser. */
export type ChartMarker = { id: string; label: string };

const tick = { fill: 'var(--color-fg-subtle)', fontSize: 11 };

function useFormats(timeZone: string) {
  const { f } = useI18n();
  const zone = { timeZone };
  const day = new Intl.DateTimeFormat(f.tag, { month: 'short', day: 'numeric', ...zone });
  const full = new Intl.DateTimeFormat(f.tag, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', ...zone });
  const decimal = new Intl.NumberFormat(f.tag, { maximumFractionDigits: 2 });
  const value = (unit: ChartUnit, amount: number, axis = false): string => {
    if (unit === 'effort') return f.formatEffort(amount);
    if (unit === 'percent') return f.formatPercent(amount / 100, axis ? 0 : 1);
    if (unit === 'decimal') return decimal.format(amount);
    return axis ? f.formatCompact(amount) : f.formatInteger(amount);
  };
  return { day: (date: string) => day.format(new Date(date)), full: (date: string) => full.format(new Date(date)), value };
}

function Swatch({ series }: { series: ChartSeries }) {
  if (series.kind === 'line') return <span className={series.dashed ? 'h-0 w-3 border-t-2 border-dashed' : 'h-0.5 w-3 rounded-full'} style={series.dashed ? { borderColor: series.color } : { backgroundColor: series.color }} aria-hidden />;
  return <span className="size-2 rounded-xs" style={{ backgroundColor: series.color }} aria-hidden />;
}

function PointTooltip({ point, series, unit, timeZone, marker }: { point: ChartPoint | undefined; series: ChartSeries[]; unit: ChartUnit; timeZone: string; marker: string | undefined }) {
  const { t } = useI18n();
  const format = useFormats(timeZone);
  if (!point) return null;
  return (
    <div className="max-w-72 rounded-md border border-border bg-surface-elevated px-3 py-2 text-caption shadow-overlay">
      <p className="text-fg">{t('Analysis #{number}', { number: point.number })}</p>
      <p className="mb-1.5 text-fg-muted">{format.full(point.date)}</p>
      <ul className="flex flex-col gap-1">
        {series.map((entry) => {
          const amount = point.values[entry.key];
          return (
            <li key={entry.key} className="flex items-center justify-between gap-6">
              <span className="flex items-center gap-1.5 text-fg-muted">
                <Swatch series={entry} /> {entry.label}
              </span>
              <span className="numeric text-fg">{amount === null || amount === undefined ? t('No data') : format.value(unit, amount)}</span>
            </li>
          );
        })}
      </ul>
      {point.note ? <p className="mt-1.5 border-t border-border-subtle pt-1.5 text-fg-muted">{point.note}</p> : null}
      {marker ? <p className="mt-1.5 border-t border-border-subtle pt-1.5 text-warning-text">{marker}</p> : null}
      {point.href ? <p className="mt-1.5 text-fg-subtle">{t('Click to open the analysis')}</p> : null}
    </div>
  );
}

export function TrendChart({
  points,
  series,
  markers = [],
  unit = 'integer',
  timeZone,
  summary,
  domain,
  height = 240,
}: {
  points: ChartPoint[];
  series: ChartSeries[];
  markers?: ChartMarker[];
  unit?: ChartUnit;
  timeZone: string;
  /** Text alternative of the chart. */
  summary: string;
  domain?: [number, number];
  height?: number;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const format = useFormats(timeZone);
  const data = points.map((point) => ({ __id: point.id, ...point.values }));
  const byId = new Map(points.map((point) => [point.id, point]));
  const markerOf = (id: string) => markers.find((marker) => marker.id === id)?.label;
  const showDots = points.length <= 12;
  const linked = points.some((point) => point.href);

  const open = (state: { activeLabel?: string | number | undefined; activeIndex?: string | number | null | undefined }) => {
    const point = (typeof state.activeLabel === 'string' ? byId.get(state.activeLabel) : undefined) ?? points[Number(state.activeIndex)];
    if (point?.href) router.push(point.href);
  };

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-muted">
        {series.map((entry) => (
          <span key={entry.key} className="flex items-center gap-1.5">
            <Swatch series={entry} /> {entry.label}
          </span>
        ))}
        {markers.length > 0 ? (
          <span className="flex items-center gap-1.5 text-warning-text">
            <span className="h-3 w-0 border-l border-dashed" style={{ borderColor: 'var(--color-warning)' }} aria-hidden /> {[...new Set(markers.map((marker) => marker.label))].join(' · ')}
          </span>
        ) : null}
      </figcaption>
      <div role="img" aria-label={summary} className="w-full" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }} onClick={open} {...(linked ? { style: { cursor: 'pointer' } } : {})} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--color-border-subtle)" />
            <XAxis dataKey="__id" tickFormatter={(id: string) => format.day(byId.get(id)?.date ?? '')} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--color-border)' }} minTickGap={28} tickMargin={8} padding={{ left: 12, right: 12 }} />
            <YAxis domain={domain ?? [0, 'auto']} allowDecimals={unit === 'decimal'} tick={tick} tickLine={false} axisLine={false} width={56} tickFormatter={(amount: number) => format.value(unit, amount, true)} />
            <Tooltip
              cursor={{ stroke: 'var(--color-border-strong)', strokeWidth: 1 }}
              content={(props) => {
                const id = (props.payload?.[0]?.payload as { __id?: string } | undefined)?.__id;
                return props.active && id ? <PointTooltip point={byId.get(id)} series={series} unit={unit} timeZone={timeZone} marker={markerOf(id)} /> : null;
              }}
            />
            {markers.map((marker) => (
              <ReferenceLine key={marker.id} x={marker.id} stroke="var(--color-warning)" strokeDasharray="3 3" />
            ))}
            {series.map((entry) =>
              entry.kind === 'bar' ? (
                <Bar key={entry.key} dataKey={entry.key} {...(entry.stack ? { stackId: entry.stack } : {})} fill={entry.color} isAnimationActive={false} maxBarSize={22} />
              ) : entry.kind === 'area' ? (
                <Area key={entry.key} type="monotone" dataKey={entry.key} {...(entry.stack ? { stackId: entry.stack } : {})} stroke={entry.color} fill={entry.color} fillOpacity={0.28} strokeWidth={1.5} dot={showDots ? { r: 2, fill: entry.color, strokeWidth: 0 } : false} activeDot={{ r: 3 }} isAnimationActive={false} />
              ) : (
                <Line
                  key={entry.key}
                  type="monotone"
                  dataKey={entry.key}
                  stroke={entry.color}
                  strokeWidth={2}
                  {...(entry.dashed ? { strokeDasharray: '4 4' } : {})}
                  dot={showDots ? { r: 3, fill: entry.color, stroke: 'var(--color-surface)', strokeWidth: 2 } : false}
                  activeDot={{ r: 4, fill: entry.color, stroke: 'var(--color-surface)', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {/* The same numbers as a table, for assistive technology and for reaching each analysis by keyboard. */}
      <table className="sr-only">
        <caption>{summary}</caption>
        <thead>
          <tr>
            <th scope="col">{t('Analysis')}</th>
            <th scope="col">{t('Date')}</th>
            {series.map((entry) => (
              <th key={entry.key} scope="col">{entry.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.id}>
              <th scope="row">{point.href ? <Link href={point.href}>#{point.number}</Link> : `#${point.number}`}</th>
              <td>{format.full(point.date)}</td>
              {series.map((entry) => {
                const amount = point.values[entry.key];
                return <td key={entry.key}>{amount === null || amount === undefined ? t('No data') : format.value(unit, amount)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
