import { DEFAULT_LOCALE, type Locale } from './config';
import { tr } from './tr';

export type Vars = Record<string, string | number>;
/**
 * Translates an English source string. The source text is the key (gettext style), so a missing
 * translation falls back to readable English instead of a key. `{name}` placeholders are filled from `vars`.
 */
export type T = (source: string, vars?: Vars) => string;

const DICTIONARIES: Record<Locale, Readonly<Record<string, string>> | null> = { en: null, tr };

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match)) : text);

const cache = new Map<Locale, T>();

export function createT(locale: Locale = DEFAULT_LOCALE): T {
  let t = cache.get(locale);
  if (!t) {
    const dictionary = DICTIONARIES[locale];
    const development = process.env.NODE_ENV === 'development';
    // Development aid: name untranslated strings once, so gaps show up while browsing. Texts this
    // translator produced itself (an action message translated again on its way out) are not gaps.
    const seen = new Set<string>();
    t = (source, vars) => {
      const translated = dictionary?.[source];
      const text = fill(translated ?? source, vars);
      if (development && dictionary) {
        if (translated === undefined && /[a-z]{2}/.test(source) && !seen.has(source)) console.warn(`[i18n] missing ${locale} translation: ${JSON.stringify(source)}`);
        seen.add(source).add(text);
      }
      return text;
    };
    cache.set(locale, t);
  }
  return t;
}
