/** Query-string helpers of the analysis results page. Unknown values are dropped, never passed on. */

export type Query = Record<string, string | string[] | undefined>;

export const RESULT_TABS = ['overview', 'issues', 'compare', 'files'] as const;
export type ResultTab = (typeof RESULT_TABS)[number];

export const text = (query: Query, key: string, max = 300): string => {
  const value = query[key];
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
};

export const oneOf = <T extends string>(values: readonly T[], value: string): T | '' => ((values as readonly string[]).includes(value) ? (value as T) : '');

export const pageOf = (query: Query, key = 'page'): number => {
  const value = Number.parseInt(text(query, key, 7), 10);
  return Number.isInteger(value) && value > 0 ? value : 1;
};

/** A whole number from 0 to 100, or '' when the text is not one. */
export const percent = (value: string): string => (/^\d{1,3}$/.test(value) && Number(value) <= 100 ? String(Number(value)) : '');

/** `base?…` with the given parameters; empty values are left out. */
export function hrefWith(base: string, params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== null && value !== undefined && value !== '') search.set(key, String(value));
  const query = search.toString();
  return query ? `${base}?${query}` : base;
}
