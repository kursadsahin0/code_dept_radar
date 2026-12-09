/** Supported interface languages. English is the source language; other locales translate it. */
export const LOCALES = ['en', 'tr'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
/** Preference cookie (not sensitive; readable by the client so the switcher can show the current value). */
export const LOCALE_COOKIE = 'cdr.locale';
export const LOCALE_LABEL: Record<Locale, string> = { en: 'English', tr: 'Türkçe' };
/** BCP 47 tags for Intl formatting and Open Graph. */
export const LOCALE_TAG: Record<Locale, string> = { en: 'en-US', tr: 'tr-TR' };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** Picks the first supported language from an Accept-Language header. */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const ranked = header
    .split(',')
    .map((part) => {
      const [tag = '', q] = part.trim().split(';q=');
      return { lang: tag.toLowerCase().split('-')[0] ?? '', q: q === undefined ? 1 : Number.parseFloat(q) || 0 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { lang } of ranked) if (isLocale(lang)) return lang;
  return DEFAULT_LOCALE;
}
