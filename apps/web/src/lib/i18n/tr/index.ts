import { analysis } from './analysis';
import { analytics } from './analytics';
import { app } from './app';
import { auth } from './auth';
import { projects } from './projects';
import { reports } from './reports';
import { results } from './results';
import { rules } from './rules';
import { marketing } from './marketing';

/**
 * Turkish dictionary. Keys are the English source strings used in `t('…')`; a missing key falls back
 * to English. `tests/i18n.test.ts` fails when a literal `t('…')` call has no entry here.
 */
export const tr: Readonly<Record<string, string>> = { ...reports, ...analytics, ...rules, ...results, ...analysis, ...projects, ...marketing, ...auth, ...app };
