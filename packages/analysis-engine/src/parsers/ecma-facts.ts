import { createHash } from 'node:crypto';

import ts from 'typescript';

import { asFunction, isRequireCall, nameText, type FunctionEntry, type FunctionNode } from './ecma';
import { collectSecurityFacts } from './security-facts';
import type {
  ClassFacts,
  ConditionFacts,
  FunctionFacts,
  FunctionKind,
  MagicNumberFacts,
  MarkerFacts,
  MarkerKind,
  SourceFacts,
  UnreachableFacts,
  UnusedImportFacts,
  UnusedVariableFacts,
} from './types';

/*
 * Facts for debt detection, read from the same syntax tree the metrics come from. Nothing here is
 * inferred from text alone: positions are node positions, comments are the comment ranges the
 * scanner attaches to tokens, and names are identifier nodes.
 *
 * There is no type checker (one file is parsed on its own), so "unused" is decided by name within
 * the file. That can only miss an unused name (when another binding shares it); it cannot report a
 * name that is referenced.
 */

/** Per-file cap of each list, so a pathological file cannot produce unbounded results. */
export const MAX_FACTS_PER_LIST = 1_000;
/** Function bodies shorter than this are not hashed for duplicate detection. */
export const MIN_HASHED_BODY_TOKENS = 30;
/** Numbers that carry no hidden meaning in practice. */
const PLAIN_NUMBERS = new Set([0, 1, 2]);
const MARKER = /\b(TODO|FIXME|HACK|XXX)\b/;

const LOGICAL = new Set<ts.SyntaxKind>([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);
const JSX_PARENTS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.JsxElement,
  ts.SyntaxKind.JsxOpeningElement,
  ts.SyntaxKind.JsxClosingElement,
  ts.SyntaxKind.JsxSelfClosingElement,
  ts.SyntaxKind.JsxFragment,
  ts.SyntaxKind.JsxOpeningFragment,
  ts.SyntaxKind.JsxClosingFragment,
  ts.SyntaxKind.JsxExpression,
]);

const isJsDoc = (node: ts.Node) => node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;

function functionKind(node: FunctionNode): FunctionKind {
  switch (node.kind) {
    case ts.SyntaxKind.ArrowFunction:
      return 'arrow';
    case ts.SyntaxKind.MethodDeclaration:
      return 'method';
    case ts.SyntaxKind.Constructor:
      return 'constructor';
    case ts.SyntaxKind.GetAccessor:
    case ts.SyntaxKind.SetAccessor:
      return 'accessor';
    default:
      return 'function';
  }
}

function className(node: ts.ClassLikeDeclaration, source: ts.SourceFile): string {
  const own = nameText(node.name, source);
  if (own) return own;
  const parent = node.parent as ts.Node | undefined;
  if (parent && (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent))) return nameText(parent.name, source) ?? '(anonymous class)';
  return '(anonymous class)';
}

/** Leaf tokens of a subtree in source order, without JSDoc. */
function forEachToken(node: ts.Node, source: ts.SourceFile, visit: (token: ts.Node) => void): void {
  if (isJsDoc(node)) return;
  const children = node.getChildren(source);
  if (children.length === 0) {
    if (node.kind !== ts.SyntaxKind.EndOfFileToken && node.getEnd() > node.getStart(source)) visit(node);
    return;
  }
  for (const child of children) forEachToken(child, source, visit);
}

/**
 * Normalized token signature of a function body: structure is kept, local names and literal values
 * are not. Member names (`value.trim`, `list.push`) are kept as written — which members a body
 * touches is part of what it does, and replacing them would match bodies that call different things.
 */
function bodySignature(body: ts.Node, source: ts.SourceFile): { tokens: number; hash: string | null } {
  const names = new Map<string, number>();
  const parts: string[] = [];
  forEachToken(body, source, (token) => {
    switch (token.kind) {
      case ts.SyntaxKind.Identifier:
      case ts.SyntaxKind.PrivateIdentifier: {
        const text = (token as ts.Identifier).text;
        if (ts.isPropertyAccessExpression(token.parent) && token.parent.name === token) {
          parts.push(`m:${text}`);
          break;
        }
        let index = names.get(text);
        if (index === undefined) {
          index = names.size;
          names.set(text, index);
        }
        parts.push(`i${index}`);
        break;
      }
      case ts.SyntaxKind.StringLiteral:
      case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      case ts.SyntaxKind.TemplateHead:
      case ts.SyntaxKind.TemplateMiddle:
      case ts.SyntaxKind.TemplateTail:
      case ts.SyntaxKind.JsxText:
        parts.push(`s${token.kind}`);
        break;
      case ts.SyntaxKind.NumericLiteral:
      case ts.SyntaxKind.BigIntLiteral:
        parts.push('n');
        break;
      default:
        parts.push(String(token.kind));
    }
  });
  if (parts.length < MIN_HASHED_BODY_TOKENS) return { tokens: parts.length, hash: null };
  return { tokens: parts.length, hash: createHash('sha256').update(parts.join(' ')).digest('hex').slice(0, 32) };
}

function countLogicalOperators(expression: ts.Node): number {
  let count = 0;
  const walk = (node: ts.Node) => {
    if (asFunction(node)) return;
    if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) count += 1;
    ts.forEachChild(node, walk);
  };
  walk(expression);
  return count;
}

/** True when the number is already named by its context, or is not a value at all. */
function isNamedNumber(literal: ts.Node): boolean {
  let node: ts.Node = literal;
  let parent = node.parent as ts.Node | undefined;
  // Step out of wrappers that do not change what the number is: (5), -5, 5 as const, 5 satisfies T.
  while (parent && (ts.isParenthesizedExpression(parent) || ts.isPrefixUnaryExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent) || ts.isNonNullExpression(parent))) {
    node = parent;
    parent = node.parent as ts.Node | undefined;
  }
  if (!parent) return true;
  // An initializer is named by what it initializes: `const limit = 50`, `retries = 3`, `{ size = 10 }`.
  if (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent)) return parent.initializer === node;
  if (ts.isPropertyAssignment(parent) || ts.isEnumMember(parent) || ts.isJsxExpression(parent) || ts.isJsxAttribute(parent)) return true;
  if (ts.isElementAccessExpression(parent)) return parent.argumentExpression === node;
  if (ts.isLiteralTypeNode(parent) || ts.isTypeNode(parent)) return true;
  // A table of values: [10, 20, 30] is named by whatever holds the array.
  if (ts.isArrayLiteralExpression(parent)) return true;
  return false;
}

function numericValue(literal: ts.NumericLiteral): number {
  const value = Number(literal.text);
  const parent = literal.parent as ts.Node | undefined;
  return parent && ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.MinusToken ? -value : value;
}

const EXIT_KIND: Partial<Record<ts.SyntaxKind, UnreachableFacts['after']>> = {
  [ts.SyntaxKind.ReturnStatement]: 'return',
  [ts.SyntaxKind.ThrowStatement]: 'throw',
  [ts.SyntaxKind.BreakStatement]: 'break',
  [ts.SyntaxKind.ContinueStatement]: 'continue',
};

/** Declarations that are hoisted or erased, so they are meaningful even after an exit statement. */
function survivesExit(statement: ts.Statement): boolean {
  if (ts.isFunctionDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEmptyStatement(statement)) return true;
  if (ts.isVariableStatement(statement)) {
    const isVar = (statement.declarationList.flags & ts.NodeFlags.BlockScoped) === 0;
    return isVar && statement.declarationList.declarations.every((declaration) => !declaration.initializer);
  }
  return false;
}

type Comment = { pos: number; end: number };

/** Every comment of the file, found through the trivia of its tokens (never by scanning raw text). */
function collectComments(source: ts.SourceFile): Comment[] {
  const text = source.text;
  const seen = new Map<number, Comment>();
  const add = (ranges: readonly ts.CommentRange[] | undefined) => {
    for (const range of ranges ?? []) seen.set(range.pos, { pos: range.pos, end: range.end });
  };
  const walk = (node: ts.Node) => {
    if (isJsDoc(node)) return;
    // JSX text is content, not trivia: `//` inside it is not a comment.
    if (node.kind !== ts.SyntaxKind.JsxText) {
      add(ts.getLeadingCommentRanges(text, node.getFullStart()));
      const parent = node.parent as ts.Node | undefined;
      // After a JSX tag or expression comes JSX content, where `//` is text again.
      if (!parent || !JSX_PARENTS.has(parent.kind)) add(ts.getTrailingCommentRanges(text, node.getEnd()));
    }
    for (const child of node.getChildren(source)) walk(child);
  };
  walk(source);
  return [...seen.values()].sort((a, b) => a.pos - b.pos);
}

export function collectEcmaFacts(source: ts.SourceFile, entries: readonly FunctionEntry[]): SourceFacts {
  const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;
  let truncated = false;
  const push = <T>(list: T[], item: T) => {
    if (list.length < MAX_FACTS_PER_LIST) list.push(item);
    else truncated = true;
  };

  const metricsOf = new Map<ts.Node, FunctionEntry['metrics']>(entries.map((entry) => [entry.node, entry.metrics]));

  // ── Functions ──
  const functions: FunctionFacts[] = entries.map(({ node, metrics }) => {
    const parent = node.parent as ts.Node | undefined;
    const signature = bodySignature(node.body ?? node, source);
    return {
      ...metrics,
      kind: functionKind(node),
      className: parent && ts.isClassLike(parent) ? className(parent, source) : null,
      bodyTokens: signature.tokens,
      bodyHash: signature.hash,
    };
  });

  const classes: ClassFacts[] = [];
  const conditions: ConditionFacts[] = [];
  const magicNumbers: MagicNumberFacts[] = [];
  const unreachable: UnreachableFacts[] = [];
  const modules = new Set<string>();

  // Name usage, for the unused checks.
  const uses = new Map<string, number>();
  const use = (name: string) => uses.set(name, (uses.get(name) ?? 0) + 1);
  type ImportBinding = { name: string; module: string; node: ts.Node };
  const imports: ImportBinding[] = [];
  type LocalBinding = { name: string; node: ts.Identifier; owner: FunctionEntry['metrics'] };
  const locals: LocalBinding[] = [];

  const checkStatements = (statements: ts.NodeArray<ts.Statement>, owner: FunctionEntry['metrics'] | null) => {
    for (let index = 0; index < statements.length - 1; index += 1) {
      const exit = statements[index];
      const after = exit ? EXIT_KIND[exit.kind] : undefined;
      if (!after) continue;
      const dead = statements.slice(index + 1).filter((statement) => !survivesExit(statement));
      const first = dead[0];
      const last = dead[dead.length - 1];
      if (first && last) push(unreachable, { line: lineOf(first.getStart(source)), endLine: lineOf(last.getEnd()), after, functionName: owner?.name ?? null, functionLine: owner?.line ?? null });
      break;
    }
  };

  const recordCondition = (test: ts.Expression | undefined, construct: ConditionFacts['construct'], owner: FunctionEntry['metrics'] | null) => {
    if (!test) return;
    const operators = countLogicalOperators(test);
    if (operators < 2) return;
    push(conditions, { line: lineOf(test.getStart(source)), endLine: lineOf(test.getEnd()), construct, operators, functionName: owner?.name ?? null, functionLine: owner?.line ?? null });
  };

  const recordLocal = (name: ts.BindingName, owner: FunctionEntry['metrics']) => {
    if (ts.isIdentifier(name)) {
      if (!name.text.startsWith('_')) locals.push({ name: name.text, node: name, owner });
      return;
    }
    // `const { a, ...rest } = x` names `a` to leave it out of `rest`; such patterns are not judged.
    if (name.elements.some((element) => ts.isBindingElement(element) && element.dotDotDotToken)) return;
    for (const element of name.elements) if (ts.isBindingElement(element)) recordLocal(element.name, owner);
  };

  function visit(node: ts.Node, owner: FunctionEntry['metrics'] | null): void {
    const ownMetrics = metricsOf.get(node);
    const scope = ownMetrics ?? owner;

    switch (node.kind) {
      case ts.SyntaxKind.Identifier: {
        const parent = node.parent as ts.Node | undefined;
        // The right side of `a.b` and `A.B` names a member, not a binding of this file.
        const isMemberName = parent && ((ts.isPropertyAccessExpression(parent) && parent.name === node) || (ts.isQualifiedName(parent) && parent.right === node));
        if (!isMemberName) use((node as ts.Identifier).text);
        return;
      }
      case ts.SyntaxKind.ImportDeclaration: {
        const declaration = node as ts.ImportDeclaration;
        const module = ts.isStringLiteralLike(declaration.moduleSpecifier) ? declaration.moduleSpecifier.text : '';
        if (module) modules.add(module);
        const clause = declaration.importClause;
        if (clause) {
          if (clause.name) imports.push({ name: clause.name.text, module, node: clause.name });
          const bindings = clause.namedBindings;
          if (bindings && ts.isNamespaceImport(bindings)) imports.push({ name: bindings.name.text, module, node: bindings.name });
          if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) imports.push({ name: element.name.text, module, node: element.name });
        }
        return;
      }
      case ts.SyntaxKind.ImportEqualsDeclaration:
      case ts.SyntaxKind.ExportDeclaration: {
        const specifier = ts.isImportEqualsDeclaration(node) ? (ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression : undefined) : (node as ts.ExportDeclaration).moduleSpecifier;
        if (specifier && ts.isStringLiteralLike(specifier)) modules.add(specifier.text);
        break;
      }
      case ts.SyntaxKind.CallExpression: {
        const call = node as ts.CallExpression;
        const [argument] = call.arguments;
        if ((call.expression.kind === ts.SyntaxKind.ImportKeyword || isRequireCall(call)) && argument && ts.isStringLiteralLike(argument)) modules.add(argument.text);
        break;
      }
      case ts.SyntaxKind.ClassDeclaration:
      case ts.SyntaxKind.ClassExpression: {
        const declaration = node as ts.ClassLikeDeclaration;
        const members = declaration.members.map((member) => metricsOf.get(member)).filter((metrics) => metrics !== undefined);
        const line = lineOf(declaration.getStart(source));
        const endLine = lineOf(declaration.getEnd());
        push(classes, {
          name: className(declaration, source),
          line,
          endLine,
          length: endLine - line + 1,
          methodCount: members.length,
          propertyCount: declaration.members.filter((member) => ts.isPropertyDeclaration(member)).length,
          totalComplexity: members.reduce((sum, metrics) => sum + metrics.complexity, 0),
        });
        break;
      }
      case ts.SyntaxKind.IfStatement:
        recordCondition((node as ts.IfStatement).expression, 'if', scope);
        break;
      case ts.SyntaxKind.WhileStatement:
        recordCondition((node as ts.WhileStatement).expression, 'while', scope);
        break;
      case ts.SyntaxKind.DoStatement:
        recordCondition((node as ts.DoStatement).expression, 'do', scope);
        break;
      case ts.SyntaxKind.ForStatement:
        recordCondition((node as ts.ForStatement).condition, 'for', scope);
        break;
      case ts.SyntaxKind.ConditionalExpression:
        recordCondition((node as ts.ConditionalExpression).condition, 'ternary', scope);
        break;
      case ts.SyntaxKind.NumericLiteral: {
        const literal = node as ts.NumericLiteral;
        if (scope && !PLAIN_NUMBERS.has(Math.abs(numericValue(literal))) && !isNamedNumber(literal)) {
          push(magicNumbers, { line: lineOf(literal.getStart(source)), text: literal.getText(source).slice(0, 24), functionName: scope.name, functionLine: scope.line });
        }
        return;
      }
      case ts.SyntaxKind.VariableDeclaration: {
        const declaration = node as ts.VariableDeclaration;
        const list = declaration.parent as ts.Node | undefined;
        const holder = list?.parent as ts.Node | undefined;
        const isLoopBinding = holder && (ts.isForInStatement(holder) || ts.isForOfStatement(holder));
        const isAmbient = holder && ts.isVariableStatement(holder) && (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) !== 0;
        // Only locals of a function: a module-level name can be used by code this file does not show.
        if (scope && list && ts.isVariableDeclarationList(list) && !isLoopBinding && !isAmbient) recordLocal(declaration.name, scope);
        break;
      }
      case ts.SyntaxKind.Block:
      case ts.SyntaxKind.SourceFile:
      case ts.SyntaxKind.ModuleBlock:
      case ts.SyntaxKind.CaseClause:
      case ts.SyntaxKind.DefaultClause:
        checkStatements((node as ts.Block | ts.SourceFile | ts.ModuleBlock | ts.CaseOrDefaultClause).statements, scope);
        break;
      default:
        break;
    }
    ts.forEachChild(node, (child) => visit(child, scope));
  }
  visit(source, null);

  // ── Comments: markers, and names mentioned in JSDoc types of plain JavaScript ──
  const markers: MarkerFacts[] = [];
  const commentWords = new Set<string>();
  for (const comment of collectComments(source)) {
    const text = source.text.slice(comment.pos, comment.end);
    for (const word of text.match(/[A-Za-z_$][\w$]*/g) ?? []) commentWords.add(word);
    const firstLine = lineOf(comment.pos);
    text.split('\n').forEach((line, offset) => {
      const match = MARKER.exec(line);
      if (!match) return;
      const note = line.slice(match.index).replace(/\*\/\s*$/, '').trim().slice(0, 160);
      push(markers, { line: firstLine + offset, kind: match[1] as MarkerKind, text: note });
    });
  }

  // ── Unused names ──
  const isDeclarationFile = source.isDeclarationFile;
  const unusedImports: UnusedImportFacts[] = [];
  const unusedVariables: UnusedVariableFacts[] = [];
  if (!isDeclarationFile) {
    for (const binding of imports) {
      // `React` is needed by the classic JSX transform without ever being named.
      if (binding.name === 'React' || uses.has(binding.name) || commentWords.has(binding.name)) continue;
      push(unusedImports, { line: lineOf(binding.node.getStart(source)), name: binding.name, module: binding.module.slice(0, 200) });
    }
    for (const local of locals) {
      // The declaration itself is the one counted use.
      if ((uses.get(local.name) ?? 0) > 1) continue;
      push(unusedVariables, { line: lineOf(local.node.getStart(source)), name: local.name, functionName: local.owner.name, functionLine: local.owner.line });
    }
  }

  const byLine = <T extends { line: number }>(list: T[]) => list.sort((a, b) => a.line - b.line);
  const security = collectSecurityFacts(source, entries);
  return {
    functions,
    classes: byLine(classes),
    conditions: byLine(conditions),
    magicNumbers: byLine(magicNumbers),
    markers: byLine(markers),
    unusedImports: isDeclarationFile ? null : byLine(unusedImports),
    unusedVariables: isDeclarationFile ? null : byLine(unusedVariables),
    unreachable: byLine(unreachable),
    security: security.facts,
    importedModules: modules.size,
    truncated: truncated || security.truncated,
  };
}
