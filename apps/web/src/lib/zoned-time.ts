/*
 * Calendar days in a named time zone, without a date library. "Today" and "the 3rd of March" mean
 * different instants in Istanbul and in Los Angeles; date ranges are resolved in the viewer's zone.
 */

export function isTimeZone(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export type CalendarDay = { year: number; month: number; day: number };

type Clock = CalendarDay & { hour: number; minute: number; second: number };

function clockIn(instant: Date, timeZone: string): Clock {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(instant);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: of('year'), month: of('month'), day: of('day'), hour: of('hour'), minute: of('minute'), second: of('second') };
}

/** How far the zone's wall clock is ahead of UTC at `instant`, in milliseconds. */
function offsetAt(instant: Date, timeZone: string): number {
  const clock = clockIn(instant, timeZone);
  return Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second) - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The calendar day `instant` falls on in the zone. */
export function zonedDay(instant: Date, timeZone: string): CalendarDay {
  const { year, month, day } = clockIn(instant, timeZone);
  return { year, month, day };
}

/** The instant a calendar day starts in the zone. Day and month may overflow (day 0, month 13). */
export function zonedDayStart(day: CalendarDay, timeZone: string): Date {
  const wall = Date.UTC(day.year, day.month - 1, day.day);
  // The offset depends on the instant, which is what is being looked for: two rounds settle it
  // except inside a daylight-saving gap, where the first valid instant after the gap is returned.
  const first = wall - offsetAt(new Date(wall), timeZone);
  return new Date(wall - offsetAt(new Date(first), timeZone));
}

/** `YYYY-MM-DD` as a calendar day; null when it is not a real date. */
export function parseCalendarDay(value: string): CalendarDay | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

export const formatCalendarDay = (day: CalendarDay): string => `${String(day.year).padStart(4, '0')}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
