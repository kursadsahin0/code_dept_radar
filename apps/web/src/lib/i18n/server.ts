import { cookies, headers } from 'next/headers';
import { cache } from 'react';

import { createFormat } from '@/lib/format';
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, localeFromAcceptLanguage, type Locale } from './config';
import { createT } from './translate';

/**
 * Language of the current request: the visitor's saved choice, else their browser language.
 * Outside a request (tests, scripts) it is the default locale.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  try {
    const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(saved)) return saved;
    return localeFromAcceptLanguage((await headers()).get('accept-language'));
  } catch {
    return DEFAULT_LOCALE;
  }
});

/** Translator and formatters for server components, actions and emails. */
export async function getI18n() {
  const locale = await getLocale();
  return { locale, t: createT(locale), f: createFormat(locale) };
}
