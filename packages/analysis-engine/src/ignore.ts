/**
 * Ignore rules in .gitignore syntax: comments, `!` negation, trailing `/` (directories only),
 * leading or inner `/` (anchored to the rule's directory), `*`, `?`, `[...]` and `**`.
 *
 * Patterns come from untrusted repositories, so they are never compiled to regular expressions:
 * matching is done by a small glob matcher with bounded, polynomial worst-case cost.
 */

export type IgnoreSource = 'GITIGNORE' | 'DEFAULT' | 'USER';

type CharClass = { negated: boolean; ranges: [number, number][] };
type Token = { kind: 'char'; code: number } | { kind: 'any' } | { kind: 'star' } | { kind: 'class'; value: CharClass };
type Segment = { kind: 'globstar' } | { kind: 'glob'; tokens: Token[] };

export type IgnoreRule = {
  source: IgnoreSource;
  /** Directory the rule belongs to ('' for the repository root). */
  base: string;
  negated: boolean;
  directoryOnly: boolean;
  segments: Segment[];
};

const MAX_PATTERN_LENGTH = 512;
export const MAX_RULES_PER_FILE = 2_000;
export const MAX_IGNORE_FILE_BYTES = 256 * 1024;

function parseSegment(text: string): Segment {
  if (text === '**') return { kind: 'globstar' };
  const tokens: Token[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (ch === '\\' && i + 1 < text.length) {
      i += 1;
      tokens.push({ kind: 'char', code: text.charCodeAt(i) });
    } else if (ch === '*') {
      // Consecutive stars inside a segment behave like one.
      if (tokens[tokens.length - 1]?.kind !== 'star') tokens.push({ kind: 'star' });
    } else if (ch === '?') {
      tokens.push({ kind: 'any' });
    } else if (ch === '[') {
      const parsed = parseClass(text, i);
      if (parsed) {
        tokens.push({ kind: 'class', value: parsed.value });
        i = parsed.end;
      } else tokens.push({ kind: 'char', code: ch.charCodeAt(0) });
    } else {
      tokens.push({ kind: 'char', code: ch.charCodeAt(0) });
    }
  }
  return { kind: 'glob', tokens };
}

function parseClass(text: string, start: number): { value: CharClass; end: number } | null {
  let i = start + 1;
  let negated = false;
  if (text[i] === '!' || text[i] === '^') {
    negated = true;
    i += 1;
  }
  const ranges: [number, number][] = [];
  let first = true;
  for (; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (ch === ']' && !first) return { value: { negated, ranges }, end: i };
    first = false;
    let from = text.charCodeAt(i);
    if (ch === '\\' && i + 1 < text.length) {
      i += 1;
      from = text.charCodeAt(i);
    }
    if (text[i + 1] === '-' && i + 2 < text.length && text[i + 2] !== ']') {
      const to = text.charCodeAt(i + 2);
      ranges.push([Math.min(from, to), Math.max(from, to)]);
      i += 2;
    } else ranges.push([from, from]);
  }
  return null;
}

/** Parses one line of an ignore file. Returns null for blank lines, comments and unusable patterns. */
export function parseIgnoreLine(line: string, source: IgnoreSource, base = ''): IgnoreRule | null {
  let pattern = line.replace(/\r$/, '');
  // Trailing spaces are ignored unless escaped.
  pattern = pattern.replace(/(?<!\\)\s+$/, '');
  if (pattern === '' || pattern.startsWith('#')) return null;
  if (pattern.length > MAX_PATTERN_LENGTH) return null;

  let negated = false;
  if (pattern.startsWith('!')) {
    negated = true;
    pattern = pattern.slice(1);
  } else if (pattern.startsWith('\\#') || pattern.startsWith('\\!')) {
    pattern = pattern.slice(1);
  }

  let directoryOnly = false;
  if (pattern.endsWith('/')) {
    directoryOnly = true;
    pattern = pattern.replace(/\/+$/, '');
  }
  if (pattern === '') return null;

  // A slash at the start or in the middle anchors the pattern to the rule's directory.
  const anchored = pattern.includes('/');
  if (pattern.startsWith('/')) pattern = pattern.replace(/^\/+/, '');
  if (pattern === '') return null;

  const segments = pattern.split('/').filter((part) => part !== '').map(parseSegment);
  if (segments.length === 0) return null;
  if (!anchored) segments.unshift({ kind: 'globstar' });
  return { source, base, negated, directoryOnly, segments };
}

export function parseIgnoreFile(content: string, source: IgnoreSource, base = ''): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const line of content.split('\n')) {
    const rule = parseIgnoreLine(line, source, base);
    if (rule) rules.push(rule);
    if (rules.length >= MAX_RULES_PER_FILE) break;
  }
  return rules;
}

function classMatches(value: CharClass, code: number): boolean {
  const inside = value.ranges.some(([from, to]) => code >= from && code <= to);
  return inside !== value.negated;
}

function tokenMatches(token: Token, code: number): boolean {
  if (token.kind === 'char') return token.code === code;
  if (token.kind === 'any') return true;
  if (token.kind === 'class') return classMatches(token.value, code);
  return false;
}

/** Matches one path segment against glob tokens. Iterative with single-star backtracking: O(n·m). */
function matchSegment(tokens: Token[], name: string): boolean {
  let t = 0;
  let n = 0;
  let starToken = -1;
  let starName = 0;
  while (n < name.length) {
    const token = tokens[t];
    if (token && token.kind !== 'star' && tokenMatches(token, name.charCodeAt(n))) {
      t += 1;
      n += 1;
    } else if (token && token.kind === 'star') {
      starToken = t;
      starName = n;
      t += 1;
    } else if (starToken !== -1) {
      t = starToken + 1;
      starName += 1;
      n = starName;
    } else return false;
  }
  while (tokens[t]?.kind === 'star') t += 1;
  return t === tokens.length;
}

/** Matches path segments against rule segments; `**` spans any number of directories. Memoized. */
function matchSegments(rule: Segment[], parts: string[]): boolean {
  const memo = new Map<number, boolean>();
  const visit = (r: number, p: number): boolean => {
    if (r === rule.length) return p === parts.length;
    const key = r * (parts.length + 1) + p;
    const known = memo.get(key);
    if (known !== undefined) return known;
    const segment = rule[r] as Segment;
    let result = false;
    if (segment.kind === 'globstar') {
      // A trailing `**` matches everything inside, but not the directory itself.
      if (r === rule.length - 1) result = p < parts.length;
      else {
        for (let skip = p; skip <= parts.length && !result; skip += 1) result = visit(r + 1, skip);
      }
    } else if (p < parts.length) {
      result = matchSegment(segment.tokens, parts[p] as string) && visit(r + 1, p + 1);
    }
    memo.set(key, result);
    return result;
  };
  return visit(0, 0);
}

function ruleMatches(rule: IgnoreRule, path: string, isDirectory: boolean): boolean {
  if (rule.directoryOnly && !isDirectory) return false;
  let relative = path;
  if (rule.base !== '') {
    if (!path.startsWith(`${rule.base}/`)) return false;
    relative = path.slice(rule.base.length + 1);
  }
  return matchSegments(rule.segments, relative.split('/'));
}

/**
 * Ordered set of ignore rules. As in git, the last matching rule decides, and a file inside an
 * ignored directory stays ignored (a rule cannot re-include a file whose parent is excluded).
 */
export class IgnoreMatcher {
  private readonly directoryCache = new Map<string, IgnoreSource | null>();

  constructor(private readonly rules: readonly IgnoreRule[]) {}

  private decide(path: string, isDirectory: boolean): IgnoreSource | null {
    let decision: IgnoreSource | null = null;
    for (const rule of this.rules) {
      if (ruleMatches(rule, path, isDirectory)) decision = rule.negated ? null : rule.source;
    }
    return decision;
  }

  private directory(path: string): IgnoreSource | null {
    const cached = this.directoryCache.get(path);
    if (cached !== undefined) return cached;
    const slash = path.lastIndexOf('/');
    const parent = slash === -1 ? null : this.directory(path.slice(0, slash));
    const decision = parent ?? this.decide(path, true);
    this.directoryCache.set(path, decision);
    return decision;
  }

  /** Which layer ignores this file, or null when it is included. */
  ignoredBy(path: string): IgnoreSource | null {
    const slash = path.lastIndexOf('/');
    const parent = slash === -1 ? null : this.directory(path.slice(0, slash));
    return parent ?? this.decide(path, false);
  }
}
