/** Formatting helpers for technical metrics, per interface language. */

export type FormatLocale = 'en' | 'tr';

const TAG: Record<FormatLocale, string> = { en: 'en-US', tr: 'tr-TR' };
const UNITS: Record<FormatLocale, { s: string; m: string; h: string; d: string; justNow: string }> = {
  en: { s: 's', m: 'm', h: 'h', d: 'd', justNow: 'just now' },
  tr: { s: ' sn', m: ' dk', h: ' sa', d: ' g', justNow: 'az önce' },
};

function build(locale: FormatLocale) {
  const tag = TAG[locale];
  const u = UNITS[locale];
  const integer = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 });
  const dateFormat = new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric', year: 'numeric' });
  const dateTimeFormat = new Intl.DateTimeFormat(tag, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });

  const formatDate = (value: Date | string): string => dateFormat.format(new Date(value));

  return {
    /** 1284 → "1,284" (en) / "1.284" (tr). */
    formatInteger: (value: number): string => integer.format(value),
    /** 12_480 → "12.5K". Use for counts in dense UI; show the exact value in a tooltip. */
    formatCompact: (value: number): string => compact.format(value),
    formatPercent: (ratio: number, fractionDigits = 1): string => {
      const value = new Intl.NumberFormat(tag, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }).format(ratio * 100);
      return locale === 'tr' ? `%${value}` : `${value}%`;
    },
    /** Remediation effort in minutes → "45m", "3h 20m", "2d 4h" (1d = 8 working hours). */
    formatEffort: (minutes: number): string => {
      const m = Math.max(0, Math.round(minutes));
      if (m < 60) return `${m}${u.m}`;
      const hoursTotal = Math.floor(m / 60);
      const rest = m % 60;
      if (hoursTotal < 8) return rest ? `${hoursTotal}${u.h} ${rest}${u.m}` : `${hoursTotal}${u.h}`;
      const days = Math.floor(hoursTotal / 8);
      const hours = hoursTotal % 8;
      return hours ? `${days}${u.d} ${hours}${u.h}` : `${days}${u.d}`;
    },
    /** Elapsed time: "42s", "3m 12s", "1h 4m". */
    formatDuration: (ms: number): string => {
      const seconds = Math.max(0, Math.round(ms / 1000));
      if (seconds < 60) return `${seconds}${u.s}`;
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return seconds % 60 ? `${minutes}${u.m} ${seconds % 60}${u.s}` : `${minutes}${u.m}`;
      const hours = Math.floor(minutes / 60);
      return minutes % 60 ? `${hours}${u.h} ${minutes % 60}${u.m}` : `${hours}${u.h}`;
    },
    /** Signed delta for trend indicators: +12, −3.4 (uses a true minus sign). */
    formatDelta: (value: number, fractionDigits = 0): string => {
      const abs = Math.abs(value).toFixed(fractionDigits);
      if (value > 0) return `+${abs}`;
      if (value < 0) return `−${abs}`;
      return abs;
    },
    /** "Dec 7, 2026" / "7 Ara 2026". */
    formatDate,
    /** "Dec 7, 2026, 3:04 PM" / "7 Ara 2026 15:04". */
    formatDateTime: (value: Date | string): string => dateTimeFormat.format(new Date(value)),
    /** "5 minutes ago", "yesterday"; falls back to a date after 30 days. */
    formatRelative: (value: Date | string, now: Date = new Date()): string => {
      const date = new Date(value);
      const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
      const abs = Math.abs(seconds);
      if (abs < 45) return u.justNow;
      if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
      if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour');
      if (abs < 30 * 86_400) return relative.format(Math.round(seconds / 86_400), 'day');
      return formatDate(date);
    },
    /** Intl locale tag for one-off formatters. */
    tag,
  };
}

export type Format = ReturnType<typeof build>;
const formats = new Map<FormatLocale, Format>();

export function createFormat(locale: FormatLocale = 'en'): Format {
  let format = formats.get(locale);
  if (!format) {
    format = build(locale);
    formats.set(locale, format);
  }
  return format;
}

// English formatters for code that is not locale-aware (design-system showcase, tests).
export const { formatInteger, formatCompact, formatPercent, formatEffort, formatDuration, formatDelta, formatDate, formatDateTime, formatRelative } = createFormat('en');
