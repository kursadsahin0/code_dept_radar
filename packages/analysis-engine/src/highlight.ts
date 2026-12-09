import ts from 'typescript';

import type { LanguageId } from './vocabulary';

/*
 * Syntax classification for the code viewer. Source text goes in, classified text segments come
 * out — never markup. The viewer renders each segment as a text node, so nothing in a repository
 * file can become HTML.
 */

export type TokenKind = 'plain' | 'keyword' | 'string' | 'number' | 'comment';
export type HighlightToken = { text: string; kind: TokenKind };
export type HighlightLine = { number: number; tokens: HighlightToken[] };

type Span = { start: number; end: number; kind: TokenKind };

const SCRIPT_KIND: Record<string, ts.ScriptKind> = { ts: ts.ScriptKind.TS, tsx: ts.ScriptKind.TSX, mts: ts.ScriptKind.TS, cts: ts.ScriptKind.TS, js: ts.ScriptKind.JSX, jsx: ts.ScriptKind.JSX, mjs: ts.ScriptKind.JS, cjs: ts.ScriptKind.JS };

function kindOf(token: ts.Node): TokenKind {
  const kind = token.kind;
  if (kind >= ts.SyntaxKind.FirstKeyword && kind <= ts.SyntaxKind.LastKeyword) return 'keyword';
  if (kind === ts.SyntaxKind.NumericLiteral || kind === ts.SyntaxKind.BigIntLiteral) return 'number';
  if (
    kind === ts.SyntaxKind.StringLiteral ||
    kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
    kind === ts.SyntaxKind.TemplateHead ||
    kind === ts.SyntaxKind.TemplateMiddle ||
    kind === ts.SyntaxKind.TemplateTail ||
    kind === ts.SyntaxKind.RegularExpressionLiteral
  ) {
    return 'string';
  }
  return 'plain';
}

/** Classified spans of a JavaScript or TypeScript file, in source order and without overlaps. */
function classify(path: string, text: string): Span[] {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, SCRIPT_KIND[extension] ?? ts.ScriptKind.TSX);
  const spans: Span[] = [];
  const seenComments = new Set<number>();
  const comments = (position: number) => {
    for (const range of [...(ts.getLeadingCommentRanges(text, position) ?? []), ...(ts.getTrailingCommentRanges(text, position) ?? [])]) {
      if (seenComments.has(range.pos)) continue;
      seenComments.add(range.pos);
      spans.push({ start: range.pos, end: range.end, kind: 'comment' });
    }
  };
  const visit = (node: ts.Node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(source);
    if (children.length > 0) {
      for (const child of children) visit(child);
      return;
    }
    // Text inside JSX is not code: a quote or slash in it starts neither a string nor a comment.
    if (node.kind !== ts.SyntaxKind.JsxText) comments(node.getFullStart());
    const start = node.getStart(source);
    const end = node.getEnd();
    if (end <= start) return;
    const kind = kindOf(node);
    if (kind !== 'plain') spans.push({ start, end, kind });
  };
  visit(source);
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const clean: Span[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    clean.push(span);
    cursor = span.end;
  }
  return clean;
}

/** Longest line the viewer shows in full; the rest of a longer line is cut off. */
export const MAX_HIGHLIGHT_LINE_LENGTH = 400;

/**
 * Lines `from`…`to` (1-based, inclusive) of a file as classified segments. JavaScript and
 * TypeScript are classified from their syntax tree; every other language is returned as plain
 * text. A file that cannot be classified is returned as plain text as well — never an error.
 */
export function highlightLines(input: { path: string; language: LanguageId | null; text: string; from: number; to: number }): { lines: HighlightLine[]; totalLines: number; highlighted: boolean } {
  const { text } = input;
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) if (text.charCodeAt(index) === 10) starts.push(index + 1);
  // A trailing newline does not start another line.
  const totalLines = text.endsWith('\n') && starts.length > 1 ? starts.length - 1 : starts.length;
  const from = Math.max(1, Math.min(input.from, totalLines));
  const to = Math.max(from, Math.min(input.to, totalLines));

  let spans: Span[] = [];
  let highlighted = false;
  if (input.language === 'typescript' || input.language === 'javascript') {
    try {
      spans = classify(input.path, text);
      highlighted = true;
    } catch {
      spans = [];
    }
  }

  const lines: HighlightLine[] = [];
  let spanIndex = 0;
  for (let number = from; number <= to; number += 1) {
    const lineStart = starts[number - 1] ?? text.length;
    let lineEnd = number < starts.length ? (starts[number] ?? text.length) - 1 : text.length;
    if (lineEnd > lineStart && text.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
    const shownEnd = Math.min(lineEnd, lineStart + MAX_HIGHLIGHT_LINE_LENGTH);
    const tokens: HighlightToken[] = [];
    const push = (start: number, end: number, kind: TokenKind) => {
      if (end <= start) return;
      const last = tokens[tokens.length - 1];
      const piece = text.slice(start, end);
      if (last && last.kind === kind) last.text += piece;
      else tokens.push({ text: piece, kind });
    };
    while (spanIndex < spans.length && (spans[spanIndex] as Span).end <= lineStart) spanIndex += 1;
    let cursor = lineStart;
    for (let index = spanIndex; index < spans.length; index += 1) {
      const span = spans[index] as Span;
      if (span.start >= shownEnd) break;
      push(cursor, Math.max(cursor, span.start), 'plain');
      push(Math.max(cursor, span.start), Math.min(span.end, shownEnd), span.kind);
      cursor = Math.max(cursor, Math.min(span.end, shownEnd));
    }
    push(cursor, shownEnd, 'plain');
    if (lineEnd > shownEnd) tokens.push({ text: '…', kind: 'comment' });
    lines.push({ number, tokens });
  }
  return { lines, totalLines, highlighted };
}
