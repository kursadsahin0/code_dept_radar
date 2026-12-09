import ts from 'typescript';

import { collectEcmaFacts } from './ecma-facts';
import type { AstMetrics, FunctionMetrics, ParseFailure, ParseResult } from './types';

/*
 * JavaScript / TypeScript analysis on the TypeScript compiler's syntax tree.
 * Only `ts.createSourceFile` is used: one file is parsed to an AST in memory. No program, type
 * checker, module resolution or emit — nothing from the analyzed repository is loaded or executed.
 */

export const TYPESCRIPT_VERSION = ts.version;

export type EcmaDialect = 'js' | 'jsx' | 'ts' | 'tsx';

const SCRIPT_KIND: Record<EcmaDialect, ts.ScriptKind> = {
  // Plain .js files are parsed with JSX enabled: JSX in .js is common and valid JS parses the same.
  js: ts.ScriptKind.JSX,
  jsx: ts.ScriptKind.JSX,
  ts: ts.ScriptKind.TS,
  tsx: ts.ScriptKind.TSX,
};

export function dialectOfPath(path: string): EcmaDialect {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.cts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  return 'js';
}

export type FunctionNode = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration | ts.ConstructorDeclaration | ts.GetAccessorDeclaration | ts.SetAccessorDeclaration;

/** Functions with a body. Overload signatures and abstract or declared members are not functions here. */
export function asFunction(node: ts.Node): FunctionNode | null {
  switch (node.kind) {
    case ts.SyntaxKind.ArrowFunction:
    case ts.SyntaxKind.FunctionExpression:
      return node as ts.ArrowFunction | ts.FunctionExpression;
    case ts.SyntaxKind.FunctionDeclaration:
    case ts.SyntaxKind.MethodDeclaration:
    case ts.SyntaxKind.Constructor:
    case ts.SyntaxKind.GetAccessor:
    case ts.SyntaxKind.SetAccessor:
      return (node as ts.FunctionLikeDeclaration).body ? (node as FunctionNode) : null;
    default:
      return null;
  }
}

export function nameText(name: ts.PropertyName | ts.BindingName | undefined, source: ts.SourceFile): string | null {
  if (!name) return null;
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
  if (ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) return name.text;
  return name.getText(source).slice(0, 80);
}

function functionName(node: FunctionNode, source: ts.SourceFile): string {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  const own = nameText(node.name, source);
  if (own) return own;
  // `const run = () => {}`, `{ run: function () {} }`, `run = () => {}` (class property or assignment).
  const parent = node.parent as ts.Node | undefined;
  if (parent) {
    if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) return nameText(parent.name, source) ?? '(anonymous)';
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node) return parent.left.getText(source).slice(0, 80);
  }
  return '(anonymous)';
}

const isThisParameter = (parameter: ts.ParameterDeclaration) => ts.isIdentifier(parameter.name) && parameter.name.text === 'this';

const SHORT_CIRCUIT = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

type Scope = { complexity: number; nesting: number };

function hasExportModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);
}

/** `module.exports = …`, `module.exports.name = …` and `exports.name = …`. */
function isCommonJsExport(node: ts.BinaryExpression): boolean {
  if (node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
  let target: ts.Expression = node.left;
  while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
    const object = target.expression;
    if (ts.isIdentifier(object) && object.text === 'exports') return true;
    if (ts.isPropertyAccessExpression(target) && ts.isIdentifier(object) && object.text === 'module' && target.name.text === 'exports') return true;
    target = object;
  }
  return false;
}

export function isRequireCall(node: ts.CallExpression): boolean {
  const [argument] = node.arguments;
  return ts.isIdentifier(node.expression) && node.expression.text === 'require' && node.arguments.length === 1 && argument !== undefined && ts.isStringLiteralLike(argument);
}

/** A measured function together with its syntax node. */
export type FunctionEntry = { metrics: FunctionMetrics; node: FunctionNode };

function collect(source: ts.SourceFile): Omit<AstMetrics, 'codeLines' | 'commentLines'> & { entries: FunctionEntry[] } {
  const entries: FunctionEntry[] = [];
  let classCount = 0;
  let importCount = 0;
  let exportCount = 0;
  const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;

  const visitChildren = (node: ts.Node, scope: Scope | null, depth: number) => ts.forEachChild(node, (child) => visit(child, scope, depth));
  const nest = (scope: Scope | null, depth: number) => {
    if (scope && depth > scope.nesting) scope.nesting = depth;
  };

  function visit(node: ts.Node, scope: Scope | null, depth: number): void {
    // Counted before the function branch below returns, so `export function f() {}` is an export too.
    if (ts.isStatement(node) && hasExportModifier(node)) exportCount += 1;

    const fn = asFunction(node);
    if (fn) {
      // A nested function is measured on its own: its branches do not count toward the enclosing one.
      const own: Scope = { complexity: 1, nesting: 0 };
      visitChildren(fn, own, 0);
      const line = lineOf(fn.getStart(source));
      const endLine = lineOf(fn.getEnd());
      entries.push({
        node: fn,
        metrics: {
          name: functionName(fn, source),
          line,
          endLine,
          length: endLine - line + 1,
          complexity: own.complexity,
          nestingDepth: own.nesting,
          parameters: fn.parameters.filter((parameter) => !isThisParameter(parameter)).length,
        },
      });
      return;
    }

    switch (node.kind) {
      case ts.SyntaxKind.ClassDeclaration:
      case ts.SyntaxKind.ClassExpression:
        classCount += 1;
        break;
      case ts.SyntaxKind.ImportDeclaration:
        importCount += 1;
        break;
      case ts.SyntaxKind.ImportEqualsDeclaration:
        if (ts.isExternalModuleReference((node as ts.ImportEqualsDeclaration).moduleReference)) importCount += 1;
        break;
      case ts.SyntaxKind.ExportDeclaration:
      case ts.SyntaxKind.ExportAssignment:
        exportCount += 1;
        break;
      case ts.SyntaxKind.CallExpression: {
        const call = node as ts.CallExpression;
        if (call.expression.kind === ts.SyntaxKind.ImportKeyword || isRequireCall(call)) importCount += 1;
        break;
      }
      default:
        break;
    }

    switch (node.kind) {
      case ts.SyntaxKind.IfStatement: {
        const statement = node as ts.IfStatement;
        if (scope) scope.complexity += 1;
        nest(scope, depth + 1);
        visit(statement.expression, scope, depth);
        visit(statement.thenStatement, scope, depth + 1);
        if (statement.elseStatement) {
          // `else if` continues the chain at the same depth; a plain `else` is one level deeper.
          visit(statement.elseStatement, scope, ts.isIfStatement(statement.elseStatement) ? depth : depth + 1);
        }
        return;
      }
      case ts.SyntaxKind.ForStatement:
      case ts.SyntaxKind.ForInStatement:
      case ts.SyntaxKind.ForOfStatement:
      case ts.SyntaxKind.WhileStatement:
      case ts.SyntaxKind.DoStatement: {
        const loop = node as ts.IterationStatement;
        if (scope) scope.complexity += 1;
        nest(scope, depth + 1);
        ts.forEachChild(node, (child) => visit(child, scope, child === loop.statement ? depth + 1 : depth));
        return;
      }
      case ts.SyntaxKind.SwitchStatement: {
        const statement = node as ts.SwitchStatement;
        nest(scope, depth + 1);
        visit(statement.expression, scope, depth);
        visit(statement.caseBlock, scope, depth + 1);
        return;
      }
      case ts.SyntaxKind.TryStatement:
        nest(scope, depth + 1);
        visitChildren(node, scope, depth + 1);
        return;
      case ts.SyntaxKind.CaseClause:
      case ts.SyntaxKind.CatchClause:
      case ts.SyntaxKind.ConditionalExpression:
        if (scope) scope.complexity += 1;
        break;
      case ts.SyntaxKind.BinaryExpression: {
        const expression = node as ts.BinaryExpression;
        if (scope && SHORT_CIRCUIT.has(expression.operatorToken.kind)) scope.complexity += 1;
        if (isCommonJsExport(expression)) exportCount += 1;
        break;
      }
      default:
        break;
    }
    visitChildren(node, scope, depth);
  }

  visit(source, null, 0);
  entries.sort((a, b) => a.metrics.line - b.metrics.line || a.metrics.endLine - b.metrics.endLine);
  const functions = entries.map((entry) => entry.metrics);
  return { functionCount: functions.length, classCount, importCount, exportCount, functions, entries };
}

/**
 * Classifies lines from the syntax tree's tokens: a line with at least one token is a code line;
 * a non-blank line without one can only contain comments.
 */
function lineStats(source: ts.SourceFile): { codeLines: number; commentLines: number } {
  const text = source.text;
  const starts = source.getLineStarts();
  const lineCount = text.length === 0 ? 0 : text.endsWith('\n') ? starts.length - 1 : starts.length;
  const code = new Uint8Array(starts.length);
  const hasInk = (from: number, to: number) => {
    for (let i = from; i < to; i += 1) {
      const c = text.charCodeAt(i);
      if (c !== 32 && c !== 9 && c !== 10 && c !== 13 && c !== 11 && c !== 12) return true;
    }
    return false;
  };

  const mark = (start: number, end: number, checkInk: boolean) => {
    const first = source.getLineAndCharacterOfPosition(start).line;
    const last = source.getLineAndCharacterOfPosition(Math.max(start, end - 1)).line;
    if (first === last) {
      if (!checkInk || hasInk(start, end)) code[first] = 1;
      return;
    }
    for (let line = first; line <= last; line += 1) {
      const from = Math.max(start, starts[line] ?? 0);
      const to = Math.min(end, starts[line + 1] ?? text.length);
      if (hasInk(from, to)) code[line] = 1;
    }
  };

  const walk = (node: ts.Node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(source);
    if (children.length === 0) {
      const start = node.getStart(source);
      const end = node.getEnd();
      if (end > start && node.kind !== ts.SyntaxKind.EndOfFileToken) mark(start, end, node.kind === ts.SyntaxKind.JsxText);
      return;
    }
    for (const child of children) walk(child);
  };
  walk(source);

  let codeLines = 0;
  let commentLines = 0;
  for (let line = 0; line < lineCount; line += 1) {
    if (code[line]) codeLines += 1;
    else if (hasInk(starts[line] ?? 0, starts[line + 1] ?? text.length)) commentLines += 1;
  }
  return { codeLines, commentLines };
}

type WithParseDiagnostics = ts.SourceFile & { parseDiagnostics?: readonly ts.DiagnosticWithLocation[] };

/** Parses source text and measures it. Syntax errors are returned as a failure, never thrown. */
export function analyzeEcmaSource(fileName: string, text: string, dialect: EcmaDialect): ParseResult {
  let failure: ParseFailure;
  try {
    const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, /* setParentNodes */ true, SCRIPT_KIND[dialect]);
    const [diagnostic] = (source as WithParseDiagnostics).parseDiagnostics ?? [];
    if (!diagnostic) {
      const { entries, ...ast } = collect(source);
      return { ok: true, metrics: { ...lineStats(source), ...ast }, facts: collectEcmaFacts(source, entries) };
    }
    failure = {
      kind: 'SYNTAX_ERROR',
      message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ').slice(0, 300),
      line: source.getLineAndCharacterOfPosition(diagnostic.start).line + 1,
    };
  } catch (error) {
    // Pathological input (for example nesting deep enough to exhaust the stack) fails this file only.
    failure = { kind: 'PARSER_ERROR', message: error instanceof RangeError ? 'The file is nested too deeply to analyze.' : 'The parser could not process this file.', line: null };
  }
  return { ok: false, error: failure };
}
