'use client';

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/client';

/** Which direction is an improvement for this metric. Debt, issues and complexity are lower-is-better. */
export type TrendPolarity = 'lower-is-better' | 'higher-is-better';

type TrendIndicatorProps = {
  /** Change versus the comparison point (e.g. previous run). */
  delta: number;
  polarity: TrendPolarity;
  /** Custom display of the delta (e.g. effort formatting). Defaults to a signed integer. */
  formatted?: string | undefined;
  /** What the delta is relative to, used in the accessible label. */
  comparedTo?: string | undefined;
  className?: string | undefined;
};

/**
 * Direction + magnitude of change. Color expresses good/bad (based on polarity), the arrow expresses
 * direction, so "debt went down" reads green with a down arrow.
 */
export function TrendIndicator({ delta, polarity, formatted, comparedTo, className }: TrendIndicatorProps) {
  const { t, f } = useI18n();
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const improved = direction !== 'flat' && (direction === 'down') === (polarity === 'lower-is-better');
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const text = formatted ?? f.formatDelta(delta);
  const verdict = direction === 'flat' ? t('no change') : improved ? t('improved') : t('worse');

  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-caption font-medium numeric',
        direction === 'flat' ? 'text-fg-subtle' : improved ? 'text-success-text' : 'text-danger-text',
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span aria-hidden>{direction === 'flat' ? '0' : text}</span>
      <span className="sr-only">
        {direction === 'flat' ? t('No change') : `${direction === 'up' ? t('Up') : t('Down')} ${text}`}, {t('compared with {when}', { when: comparedTo ?? t('previous run') })}, {verdict}
      </span>
    </span>
  );
}

type SparklineProps = {
  values: readonly number[];
  /** Accessible summary, e.g. "Debt over the last 12 runs, falling". */
  label: string;
  width?: number | undefined;
  height?: number | undefined;
  className?: string | undefined;
};

/**
 * Inline micro-trend for metric cards. Supplementary only: the exact value and delta are always shown
 * as text next to it. Full, interactive trend charts are a separate (Recharts-based) component.
 */
export function Sparkline({ values, label, width = 96, height = 28, className }: SparklineProps) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 2;
  const points = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });
  const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${(width - pad).toFixed(1)},${height} L${pad},${height} Z`;
  const last = points[points.length - 1];

  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('shrink-0 overflow-visible text-accent', className)}
    >
      <path d={area} className="fill-current opacity-10" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      {last ? <circle cx={last[0]} cy={last[1]} r={2.5} className="fill-current stroke-surface" strokeWidth={1.5} /> : null}
    </svg>
  );
}
