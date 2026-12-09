'use client';

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import type { TrendPoint } from '@/modules/dashboard/score';
import { useI18n } from '@/lib/i18n/client';

const formats = (tag: string) => ({
  day: new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
  full: new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
});
const tick = { fill: 'var(--color-fg-subtle)', fontSize: 11 };

type TooltipProps = { active?: boolean | undefined; payload?: readonly { payload?: TrendPoint }[] | undefined; previousLabel: string | null };

function TrendTooltip({ active, payload, previousLabel }: TooltipProps) {
  const { t, f } = useI18n();
  const fullFormat = formats(f.tag).full;
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const delta = point.score !== null && point.previous !== null ? point.score - point.previous : null;
  return (
    <div className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-caption shadow-overlay">
      <p className="mb-1.5 text-fg-muted">{fullFormat.format(new Date(point.date))}</p>
      <p className="flex items-center justify-between gap-6">
        <span className="flex items-center gap-1.5 text-fg-muted">
          <span className="h-0.5 w-3 rounded-full bg-chart-1" aria-hidden /> {t('Score')}
        </span>
        <span className="numeric text-fg">{point.score ?? t('No data')}</span>
      </p>
      {previousLabel ? (
        <p className="mt-1 flex items-center justify-between gap-6">
          <span className="flex items-center gap-1.5 text-fg-muted">
            <span className="h-0 w-3 border-t border-dashed border-fg-subtle" aria-hidden /> {previousLabel}
          </span>
          <span className="numeric text-fg">{point.previous ?? t('No data')}</span>
        </p>
      ) : null}
      {delta !== null ? (
        <p className="mt-1.5 border-t border-border-subtle pt-1.5 text-fg-muted">
          {t('Change')} <span className="numeric text-fg">{f.formatDelta(delta)} {t('pts')}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Technical Debt Score over time (one axis, 0–100) with the previous period as a dashed reference line.
 * `previousLabel` is null when there is no comparison (all time).
 */
export function DebtTrendChart({ points, previousLabel }: { points: TrendPoint[]; previousLabel: string | null }) {
  const { t, f } = useI18n();
  const { day: dayFormat, full: fullFormat } = formats(f.tag);
  const scored = points.filter((p) => p.score !== null);
  const first = scored[0];
  const last = scored[scored.length - 1];
  const summary =
    first && last
      ? t('Technical Debt Score from {from} to {to}: {first} to {last}.', { from: fullFormat.format(new Date(first.date)), to: fullFormat.format(new Date(last.date)), first: first.score ?? 0, last: last.score ?? 0 })
      : t('Technical Debt Score trend.');
  const showDots = scored.length <= 8;

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-chart-1" aria-hidden /> {t('Score')}
        </span>
        {previousLabel ? (
          <span className="flex items-center gap-1.5">
            <span className="h-0 w-4 border-t border-dashed border-fg-subtle" aria-hidden /> {previousLabel}
          </span>
        ) : null}
        <span className="ml-auto text-fg-subtle">{t('Higher is better')}</span>
      </figcaption>
      <div role="img" aria-label={summary} className="h-60 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border-subtle)" />
            <XAxis
              dataKey="date"
              tickFormatter={(value: string) => dayFormat.format(new Date(value))}
              tick={tick}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-border)' }}
              minTickGap={28}
              tickMargin={8}
            />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={tick} tickLine={false} axisLine={false} width={48} />
            <Tooltip
              cursor={{ stroke: 'var(--color-border-strong)', strokeWidth: 1 }}
              content={(props) => <TrendTooltip active={props.active} payload={props.payload as TooltipProps['payload']} previousLabel={previousLabel} />}
            />
            {previousLabel ? (
              <Line
                type="monotone"
                dataKey="previous"
                stroke="var(--color-fg-subtle)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
            ) : null}
            <Line
              type="monotone"
              dataKey="score"
              stroke="var(--color-chart-1)"
              strokeWidth={2}
              dot={showDots ? { r: 3, fill: 'var(--color-chart-1)', stroke: 'var(--color-surface)', strokeWidth: 2 } : false}
              activeDot={{ r: 4, fill: 'var(--color-chart-1)', stroke: 'var(--color-surface)', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
