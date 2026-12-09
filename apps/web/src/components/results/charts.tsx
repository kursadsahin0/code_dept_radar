'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { useI18n } from '@/lib/i18n/client';

/*
 * Horizontal bar charts of the analysis results. Every number is passed in by the server from the
 * analysis' own rows; the component only draws. Colors are design tokens (CSS variables).
 */

export type BarSeries = { key: string; label: string; color: string };
export type BarRow = { id: string; label: string; detail?: string | undefined; values: Record<string, number> };

const tick = { fill: 'var(--color-fg-subtle)', fontSize: 11 };
const ROW_HEIGHT = 30;
const LABEL_CHARS = 26;

/** Keeps the end of a long label (the file name), which identifies it best. */
const shorten = (label: string) => (label.length > LABEL_CHARS ? `…${label.slice(label.length - LABEL_CHARS + 1)}` : label);

function BarTooltip({ active, row, series, totalLabel }: { active?: boolean | undefined; row: BarRow | undefined; series: BarSeries[]; totalLabel: string }) {
  const { f } = useI18n();
  if (!active || !row) return null;
  const shown = series.filter((entry) => (row.values[entry.key] ?? 0) > 0);
  const total = series.reduce((sum, entry) => sum + (row.values[entry.key] ?? 0), 0);
  return (
    <div className="max-w-80 rounded-md border border-border bg-surface-elevated px-3 py-2 text-caption shadow-overlay">
      <p className="font-mono break-all text-fg">{row.label}</p>
      {row.detail ? <p className="mt-0.5 text-fg-muted">{row.detail}</p> : null}
      <ul className="mt-1.5 flex flex-col gap-1">
        {shown.map((entry) => (
          <li key={entry.key} className="flex items-center justify-between gap-6">
            <span className="flex items-center gap-1.5 text-fg-muted">
              <span className="size-2 rounded-xs" style={{ backgroundColor: entry.color }} aria-hidden /> {entry.label}
            </span>
            <span className="numeric text-fg">{f.formatInteger(row.values[entry.key] ?? 0)}</span>
          </li>
        ))}
      </ul>
      {shown.length > 1 ? (
        <p className="mt-1.5 flex justify-between gap-6 border-t border-border-subtle pt-1.5 text-fg-muted">
          {totalLabel} <span className="numeric text-fg">{f.formatInteger(total)}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * One bar per row, stacked by series. `summary` is the text alternative of the chart; the same
 * numbers are also available as a list for assistive technology.
 */
export function StackedBars({ rows, series, summary, legend = true, monoLabels = false }: { rows: BarRow[]; series: BarSeries[]; summary: string; legend?: boolean; monoLabels?: boolean }) {
  const { t, f } = useI18n();
  const data = rows.map((row) => ({ ...row.values, __id: row.id, __label: row.label }));
  const used = series.filter((entry) => rows.some((row) => (row.values[entry.key] ?? 0) > 0));
  return (
    <figure className="flex flex-col gap-3">
      {legend && used.length > 1 ? (
        <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-muted">
          {used.map((entry) => (
            <span key={entry.key} className="flex items-center gap-1.5">
              <span className="size-2 rounded-xs" style={{ backgroundColor: entry.color }} aria-hidden /> {entry.label}
            </span>
          ))}
        </figcaption>
      ) : null}
      <div role="img" aria-label={summary} className="w-full" style={{ height: rows.length * ROW_HEIGHT + 28 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barCategoryGap={6}>
            <CartesianGrid horizontal={false} stroke="var(--color-border-subtle)" />
            <XAxis type="number" allowDecimals={false} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--color-border)' }} tickFormatter={(value: number) => f.formatCompact(value)} />
            <YAxis type="category" dataKey="__label" width={monoLabels ? 190 : 130} tick={{ ...tick, fontFamily: monoLabels ? 'var(--font-mono)' : undefined }} tickLine={false} axisLine={false} tickFormatter={shorten} interval={0} />
            <Tooltip
              cursor={{ fill: 'var(--color-surface-hover)' }}
              content={(props) => <BarTooltip active={props.active} row={rows.find((row) => row.id === (props.payload?.[0]?.payload as { __id?: string } | undefined)?.__id)} series={series} totalLabel={t('Total')} />}
            />
            {used.map((entry, index) => (
              <Bar key={entry.key} dataKey={entry.key} stackId="stack" fill={entry.color} isAnimationActive={false} maxBarSize={18} radius={index === used.length - 1 ? [0, 3, 3, 0] : 0} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="sr-only">
        {rows.map((row) => (
          <li key={row.id}>
            {row.label}: {series.filter((entry) => (row.values[entry.key] ?? 0) > 0).map((entry) => `${entry.label} ${row.values[entry.key] ?? 0}`).join(', ')}
          </li>
        ))}
      </ul>
    </figure>
  );
}
