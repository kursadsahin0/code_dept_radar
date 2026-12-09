import type { FunctionFacts } from '../../parsers/types';
import type { LanguageId } from '../../vocabulary';

/** Languages whose files are parsed to a syntax tree. */
export const PARSED: readonly LanguageId[] = ['javascript', 'typescript', 'vue'];
/** Languages whose whole file is parsed, so name usage can be established. */
export const WHOLE_FILE: readonly LanguageId[] = ['javascript', 'typescript'];

export const functionIdentity = (fn: Pick<FunctionFacts, 'name' | 'className'>) => `${fn.className ?? ''}#${fn.name}`;
export const functionLabel = (fn: Pick<FunctionFacts, 'name' | 'className'>) => (fn.className ? `${fn.className}.${fn.name}` : fn.name);
export const scopeIdentity = (name: string | null) => `#${name ?? '(module)'}`;
