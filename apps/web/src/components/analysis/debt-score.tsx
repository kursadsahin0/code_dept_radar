import type { DebtRating } from '@cdr/shared/domain';

import { cn } from '@/lib/utils';
import { RATING_META } from './meta';

const RATING_SIZE = {
  xs: 'size-4.5 rounded-xs text-micro',
  sm: 'size-5.5 rounded-sm text-caption',
  md: 'size-7 rounded-md text-label',
  lg: 'size-10 rounded-lg text-heading',
} as const;

/** A–E debt rating tile. The letter is the primary signal; color reinforces it. */
export function RatingBadge({
  rating,
  size = 'sm',
  className,
}: {
  rating: DebtRating;
  size?: keyof typeof RATING_SIZE | undefined;
  className?: string | undefined;
}) {
  return (
    <span
      role="img"
      aria-label={`Debt rating ${rating}`}
      title={`Rating ${rating} · ${RATING_META[rating].summary}`}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold text-fg-on-status',
        RATING_META[rating].bg,
        RATING_SIZE[size],
        className,
      )}
    >
      {rating}
    </span>
  );
}

const SCORE_SIZE = {
  sm: { box: 56, stroke: 4, value: 'text-subheading', caption: 'hidden' },
  md: { box: 96, stroke: 6, value: 'text-title', caption: 'text-micro' },
  lg: { box: 136, stroke: 8, value: 'text-display', caption: 'text-caption' },
} as const;

type DebtScoreProps = {
  /** Health score 0–100 (higher is better), computed by packages/scoring. */
  score: number;
  rating: DebtRating;
  size?: keyof typeof SCORE_SIZE | undefined;
  className?: string | undefined;
};

/**
 * Technical debt score: a ring gauge of the 0–100 health score, colored by the A–E rating,
 * with the rating tile beside the number. See ANALYSIS_ENGINE_DESIGN §10 for the model.
 */
export function DebtScore({ score, rating, size = 'md', className }: DebtScoreProps) {
  const { box, stroke, value, caption } = SCORE_SIZE[size];
  const clamped = Math.min(100, Math.max(0, Math.round(score)));
  const radius = (box - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;

  return (
    <div
      role="img"
      aria-label={`Health score ${clamped} out of 100, rating ${rating}`}
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: box, height: box }}
    >
      <svg width={box} height={box} viewBox={`0 0 ${box} ${box}`} className="-rotate-90" aria-hidden>
        <circle cx={box / 2} cy={box / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-chart-track" />
        <circle
          cx={box / 2}
          cy={box / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          className={cn(RATING_META[rating].stroke, 'transition-[stroke-dasharray] duration-(--duration-slow) ease-(--ease-out)')}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5" aria-hidden>
        <span className={cn('numeric leading-none font-semibold tracking-tight text-fg', value)}>{clamped}</span>
        <span className={cn('text-fg-subtle', caption)}>Health</span>
      </div>
    </div>
  );
}
