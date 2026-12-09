import { ISSUE_CATEGORIES, SEVERITIES } from '@cdr/shared/domain';
import { z } from 'zod';

import { isTimeZone, parseCalendarDay, zonedDay, zonedDayStart } from '@/lib/zoned-time';

/* Filters of the historical analytics, shared by the page, the API routes and the services. */

export const ANALYTICS_RANGES = ['7d', '30d', '90d', '6m', '12m', 'all', 'custom'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const DEFAULT_RANGE: AnalyticsRange = '90d';

/** Terminal analysis statuses. Only completed analyses have results; the others are counted as activity. */
export const ANALYTICS_STATUSES = ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'] as const;
export type AnalyticsStatus = (typeof ANALYTICS_STATUSES)[number];

/** Longest custom range, in days. */
export const MAX_RANGE_DAYS = 3660;

/** Form fields arrive as '' when left empty. */
const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());
const day = z.string().trim().refine((value) => parseCalendarDay(value) !== null, 'Enter a date as YYYY-MM-DD.');

export const analyticsFilterSchema = z
  .object({
    range: z.preprocess(blank, z.enum(ANALYTICS_RANGES).default(DEFAULT_RANGE)),
    /** Custom range, as calendar days in `tz` (both inclusive). */
    from: optional(day),
    to: optional(day),
    /** IANA time zone the days of a range are counted in. */
    tz: z.preprocess(blank, z.string().trim().refine(isTimeZone, 'Unknown time zone.').default('UTC')),
    branch: optional(z.string().trim().min(1).max(255)),
    severity: optional(z.enum(SEVERITIES)),
    category: optional(z.enum(ISSUE_CATEGORIES)),
    language: optional(z.string().trim().regex(/^[A-Za-z0-9+#_.-]{1,40}$/)),
    status: optional(z.enum(ANALYTICS_STATUSES)),
  })
  .superRefine((value, ctx) => {
    if (value.range !== 'custom') return;
    const from = value.from ? parseCalendarDay(value.from) : null;
    const to = value.to ? parseCalendarDay(value.to) : null;
    if (!from) ctx.addIssue({ code: 'custom', path: ['from'], message: 'Choose a start date.' });
    if (!to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'Choose an end date.' });
    if (!from || !to) return;
    const days = (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / 86_400_000;
    if (days < 0) ctx.addIssue({ code: 'custom', path: ['to'], message: 'The end date is before the start date.' });
    else if (days > MAX_RANGE_DAYS) ctx.addIssue({ code: 'custom', path: ['to'], message: 'The range is longer than ten years.' });
  });

export type AnalyticsFilterInput = z.input<typeof analyticsFilterSchema>;
export type AnalyticsFilter = z.output<typeof analyticsFilterSchema>;

export const fileHistorySchema = z.object({ path: z.string().min(1).max(1024) });

export type ResolvedRange = { preset: AnalyticsRange; timeZone: string; /** Null for "all time". */ from: Date | null; to: Date };

const PRESET_DAYS: Partial<Record<AnalyticsRange, number>> = { '7d': 7, '30d': 30, '90d': 90 };
const PRESET_MONTHS: Partial<Record<AnalyticsRange, number>> = { '6m': 6, '12m': 12 };

/**
 * The instants a range covers. Days are calendar days of the viewer's time zone: "last 7 days" is
 * today and the six days before it, from the first midnight to now. A custom range runs from the
 * start of its first day to the end of its last.
 */
export function resolveRange(filter: Pick<AnalyticsFilter, 'range' | 'from' | 'to' | 'tz'>, now: Date = new Date()): ResolvedRange {
  const timeZone = filter.tz;
  const base = { preset: filter.range, timeZone };
  if (filter.range === 'all') return { ...base, from: null, to: now };
  if (filter.range === 'custom') {
    const from = parseCalendarDay(filter.from ?? '');
    const to = parseCalendarDay(filter.to ?? '');
    // Unreachable through the schema, which requires both days.
    if (!from || !to) return { ...base, from: null, to: now };
    return { ...base, from: zonedDayStart(from, timeZone), to: new Date(zonedDayStart({ ...to, day: to.day + 1 }, timeZone).getTime() - 1) };
  }
  const today = zonedDay(now, timeZone);
  const days = PRESET_DAYS[filter.range];
  const months = PRESET_MONTHS[filter.range] ?? 0;
  const start = days !== undefined ? { ...today, day: today.day - (days - 1) } : { ...today, month: today.month - months };
  return { ...base, from: zonedDayStart(start, timeZone), to: now };
}
