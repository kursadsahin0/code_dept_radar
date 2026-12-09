'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { createFormat } from '@/lib/format';
import { DEFAULT_LOCALE, type Locale } from './config';
import { createT } from './translate';

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

/** Translator and formatters for client components. */
export function useI18n() {
  const locale = useContext(LocaleContext);
  return useMemo(() => ({ locale, t: createT(locale), f: createFormat(locale) }), [locale]);
}
