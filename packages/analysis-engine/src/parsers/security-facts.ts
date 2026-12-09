import ts from 'typescript';

import { isRequireCall, nameText, type FunctionEntry } from './ecma';
import type { SecurityFacts, SecurityKind } from './types';

/*
 * Facts for the security rules, read from the syntax tree of one file. Like every other fact, they
 * are decided by syntax alone: there is no type checker and no data-flow analysis across files, so a
 * finding means "this pattern is here", not "this is proven exploitable". Values of secrets are never
 * recorded — only the kind of secret and the name it is assigned to.
 */

const MAX_SECURITY_FACTS = 200;

/** Commands passed to these run in a shell. */
const SHELL_FUNCTIONS = new Set(['exec', 'execSync']);
const CHILD_PROCESS = new Set(['child_process', 'node:child_process']);
/** Methods that take SQL text as their first argument in common database clients. */
const SQL_METHODS = new Set(['query', 'execute', 'raw', 'unsafe', 'queryRaw', 'executeRaw']);
/** Prisma methods that run their argument as SQL without escaping, whatever it is. */
const UNSAFE_SQL_METHODS = new Set(['$queryRawUnsafe', '$executeRawUnsafe', 'queryRawUnsafe', 'executeRawUnsafe']);
const SQL_TEXT = /\b(select\b[\s\S]*\bfrom|insert\s+into|update\b[\s\S]*\bset|delete\s+from|where)\b/i;
const HTML_PROPERTIES = new Set(['innerHTML', 'outerHTML']);
const WEAK_HASHES = new Set(['md2', 'md4', 'md5', 'sha1', 'sha-1']);
const WEAK_CIPHER = /^(des|des-ede|des-ede3|des3|rc2|rc4|bf|blowfish)(-|$)|-ecb$/i;
const SANITIZER = /sanitiz|purify|escape/i;

/** Secret formats with a fixed prefix and shape, so a match is very unlikely to be anything else. */
const SECRET_FORMATS: readonly { name: string; pattern: RegExp; severity: 'HIGH' | 'CRITICAL' }[] = [
  { name: 'private key', pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/, severity: 'CRITICAL' },
  { name: 'AWS access key ID', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, severity: 'HIGH' },
  { name: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/, severity: 'HIGH' },
  { name: 'Slack token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/, severity: 'HIGH' },
  { name: 'Stripe secret key', pattern: /\b[rs]k_live_[0-9A-Za-z]{20,}\b/, severity: 'HIGH' },
  { name: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/, severity: 'HIGH' },
];
/** Names that hold secrets. Matched at the end of the name, so `passwordLabel` is not one. */
const SECRET_NAME = /(password|passwd|passphrase|secret|secretkey|apikey|api_key|accesstoken|access_token|authtoken|auth_token|privatekey|private_key|clientsecret|client_secret)$/i;
const PLACEHOLDER = /^(your|my|change|example|dummy|sample|test|fake|xxx|todo|placeholder|redacted|none|null|undefined|<|\$\{|\*)|example|changeme|xxxx|\.{3}/i;
/** Values that must not be guessable; Math.random is predictable. */
const UNGUESSABLE_NAME = /(token|secret|password|passwd|salt|nonce|otp|sessionid|session_id|apikey|api_key|csrf)/i;

const unwrap = (node: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) ? unwrap(node.expression) : node);

/** A value fixed in the source: a string, number or template without substitutions, or `+` of those. */
function isConstant(node: ts.Expression): boolean {
  const value = unwrap(node);
  if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) return true;
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusToken) return isConstant(value.left) && isConstant(value.right);
  return false;
}

type Built = 'template' | 'concatenation' | 'variable' | 'fixed';

/** How a string argument is made. */
function builtBy(node: ts.Expression): Built {
  const value = unwrap(node);
  if (isConstant(value)) return 'fixed';
  if (ts.isTemplateExpression(value)) return 'template';
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusToken) return 'concatenation';
  return 'variable';
}

/** The fixed text parts of a template or concatenation, to recognise SQL. */
function staticText(node: ts.Expression): string {
  const value = unwrap(node);
  if (ts.isStringLiteralLike(value)) return value.text;
  if (ts.isTemplateExpression(value)) return [value.head.text, ...value.templateSpans.map((span) => span.literal.text)].join(' ');
  if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusToken) return `${staticText(value.left)} ${staticText(value.right)}`;
  return '';
}

/** `name` of `a.b.name` or `name`; null otherwise. */
function calleeName(expression: ts.Expression): string | null {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return null;
}

/** Name a value is assigned to: variable, property, or the left side of an assignment. */
function assignedName(node: ts.Node, source: ts.SourceFile): string | null {
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
    if (ts.isVariableDeclaration(current) || ts.isPropertyAssignment(current) || ts.isPropertyDeclaration(current)) return nameText(current.name, source);
    if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = current.left;
      return ts.isPropertyAccessExpression(left) ? left.name.text : ts.isIdentifier(left) ? left.text : null;
    }
    if (ts.isBlock(current) || ts.isSourceFile(current) || ts.isExpressionStatement(current)) return null;
  }
  return null;
}

const shortText = (node: ts.Node, source: ts.SourceFile) => node.getText(source).replace(/\s+/g, ' ').slice(0, 60);

export function collectSecurityFacts(source: ts.SourceFile, entries: readonly FunctionEntry[]): { facts: SecurityFacts[]; truncated: boolean } {
  const facts: SecurityFacts[] = [];
  let truncated = false;
  const functionOf = new Map<ts.Node, FunctionEntry['metrics']>(entries.map((entry) => [entry.node, entry.metrics]));
  const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1;

  // Names bound to child_process (`import { exec }`, `import * as cp`, `const cp = require(…)`).
  const shellNames = new Set<string>();
  const processModules = new Set<string>();
  const bindChildProcess = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && CHILD_PROCESS.has(node.moduleSpecifier.text)) {
      const clause = node.importClause;
      if (clause?.name) processModules.add(clause.name.text);
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) processModules.add(bindings.name.text);
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) if (SHELL_FUNCTIONS.has((element.propertyName ?? element.name).text)) shellNames.add(element.name.text);
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer) && isRequireCall(node.initializer)) {
      const [argument] = node.initializer.arguments;
      if (!argument || !ts.isStringLiteralLike(argument) || !CHILD_PROCESS.has(argument.text)) return;
      if (ts.isIdentifier(node.name)) processModules.add(node.name.text);
      if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const imported = element.propertyName && ts.isIdentifier(element.propertyName) ? element.propertyName.text : ts.isIdentifier(element.name) ? element.name.text : null;
          if (imported && SHELL_FUNCTIONS.has(imported) && ts.isIdentifier(element.name)) shellNames.add(element.name.text);
        }
      }
    }
    ts.forEachChild(node, bindChildProcess);
  };
  bindChildProcess(source);

  const record = (kind: SecurityKind, node: ts.Node, fact: Omit<SecurityFacts, 'kind' | 'line' | 'endLine' | 'functionName' | 'functionLine'>) => {
    if (facts.length >= MAX_SECURITY_FACTS) {
      truncated = true;
      return;
    }
    let owner: FunctionEntry['metrics'] | undefined;
    for (let current: ts.Node | undefined = node.parent; current && !owner; current = current.parent) owner = functionOf.get(current);
    facts.push({ kind, line: lineOf(node.getStart(source)), endLine: lineOf(node.getEnd()), functionName: owner?.name ?? null, functionLine: owner?.line ?? null, ...fact });
  };

  const checkCall = (call: ts.CallExpression) => {
    const callee = call.expression;
    const name = calleeName(callee);
    const [first, second] = call.arguments;
    if (!name) return;

    // Code built from strings.
    if (name === 'eval' && ts.isIdentifier(callee) && first) {
      record('EVAL', call, { sink: 'eval()', detail: builtBy(first) });
      return;
    }
    if ((name === 'setTimeout' || name === 'setInterval') && first && (ts.isStringLiteralLike(unwrap(first)) || builtBy(first) === 'template' || builtBy(first) === 'concatenation')) {
      record('EVAL', call, { sink: `${name}() with a string`, detail: builtBy(first) });
      return;
    }

    // Shell commands.
    const isShellCall =
      (ts.isIdentifier(callee) && shellNames.has(callee.text)) ||
      (ts.isPropertyAccessExpression(callee) && SHELL_FUNCTIONS.has(callee.name.text) && ts.isIdentifier(callee.expression) && processModules.has(callee.expression.text));
    if (isShellCall && first && !isConstant(first)) {
      record('COMMAND_INJECTION', call, { sink: `child_process.${ts.isPropertyAccessExpression(callee) ? callee.name.text : name}()`, detail: builtBy(first) });
      return;
    }

    // SQL text assembled from strings.
    if (ts.isPropertyAccessExpression(callee) && first) {
      if (UNSAFE_SQL_METHODS.has(name) && !isConstant(first)) {
        record('SQL_INJECTION', call, { sink: `${name}()`, detail: builtBy(first) });
        return;
      }
      const built = builtBy(first);
      if (SQL_METHODS.has(name) && (built === 'template' || built === 'concatenation') && SQL_TEXT.test(staticText(first))) {
        record('SQL_INJECTION', call, { sink: `${name}()`, detail: built });
        return;
      }
    }

    // HTML written without escaping.
    if (ts.isPropertyAccessExpression(callee)) {
      const target = callee.expression;
      const html = name === 'write' || name === 'writeln' ? (ts.isIdentifier(target) && target.text === 'document' ? first : undefined) : name === 'insertAdjacentHTML' ? second : undefined;
      if (html && !isConstant(html) && !SANITIZER.test(shortText(html, source))) {
        record('HTML_INJECTION', call, { sink: name === 'insertAdjacentHTML' ? 'insertAdjacentHTML()' : `document.${name}()`, detail: builtBy(html) });
        return;
      }
    }

    // Weak algorithms.
    if ((name === 'createHash' || name === 'createHmac') && first && ts.isStringLiteralLike(unwrap(first))) {
      const algorithm = (unwrap(first) as ts.StringLiteralLike).text.toLowerCase();
      if (WEAK_HASHES.has(algorithm)) record('WEAK_CRYPTO', call, { sink: `${name}('${algorithm}')`, detail: 'hash' });
      return;
    }
    if (name === 'createCipheriv' || name === 'createDecipheriv') {
      if (first && ts.isStringLiteralLike(unwrap(first))) {
        const algorithm = (unwrap(first) as ts.StringLiteralLike).text.toLowerCase();
        if (WEAK_CIPHER.test(algorithm)) record('WEAK_CRYPTO', call, { sink: `${name}('${algorithm}')`, detail: 'cipher' });
      }
      return;
    }
    if ((name === 'createCipher' || name === 'createDecipher') && ts.isPropertyAccessExpression(callee)) {
      record('WEAK_CRYPTO', call, { sink: `${name}()`, detail: 'cipher' });
      return;
    }

    // Predictable values where unpredictable ones are needed.
    if (name === 'random' && ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'Math') {
      const target = assignedName(call, source);
      let owner: FunctionEntry['metrics'] | undefined;
      for (let current: ts.Node | undefined = call.parent; current && !owner; current = current.parent) owner = functionOf.get(current);
      const subject = target && UNGUESSABLE_NAME.test(target) ? target : owner && UNGUESSABLE_NAME.test(owner.name) ? owner.name : null;
      if (subject) record('INSECURE_RANDOM', call, { sink: 'Math.random()', detail: subject.slice(0, 60) });
    }
  };

  const checkString = (node: ts.StringLiteralLike) => {
    const text = node.text;
    if (text.length < 16) return;
    for (const format of SECRET_FORMATS) {
      if (format.pattern.test(text)) {
        record('HARDCODED_SECRET', node, { sink: 'format', detail: format.name, severity: format.severity });
        return;
      }
    }
  };

  /** `password = 'a fixed value'` and the like. */
  const checkNamedSecret = (name: string | null, value: ts.Expression | undefined, node: ts.Node) => {
    if (!name || !value || !SECRET_NAME.test(name)) return;
    const literal = unwrap(value);
    if (!ts.isStringLiteralLike(literal)) return;
    const text = literal.text;
    if (text.length < 8 || /\s/.test(text) || PLACEHOLDER.test(text) || !/[A-Za-z]/.test(text) || !/[0-9]/.test(text)) return;
    if (SECRET_FORMATS.some((format) => format.pattern.test(text))) return; // Reported by its format.
    record('HARDCODED_SECRET', node, { sink: 'name', detail: name.slice(0, 60) });
  };

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) checkCall(node);
    else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
      const body = node.arguments?.at(-1);
      record('EVAL', node, { sink: 'new Function()', detail: body ? builtBy(body) : 'fixed' });
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) checkString(node);
    else if (ts.isVariableDeclaration(node)) checkNamedSecret(ts.isIdentifier(node.name) ? node.name.text : null, node.initializer, node);
    else if (ts.isPropertyAssignment(node)) {
      const name = nameText(node.name, source);
      checkNamedSecret(name, node.initializer, node);
      const value = unwrap(node.initializer);
      // TLS certificate checks switched off.
      if ((name === 'rejectUnauthorized' || name === 'strictSSL') && value.kind === ts.SyntaxKind.FalseKeyword) record('TLS_VERIFICATION_DISABLED', node, { sink: `${name}: false`, detail: null });
      // CORS that reflects every origin and allows credentials.
      if (name === 'credentials' && value.kind === ts.SyntaxKind.TrueKeyword && ts.isObjectLiteralExpression(node.parent)) {
        const origin = node.parent.properties.find((property) => ts.isPropertyAssignment(property) && nameText(property.name, source) === 'origin');
        if (origin && ts.isPropertyAssignment(origin)) {
          const allowed = unwrap(origin.initializer);
          if (allowed.kind === ts.SyntaxKind.TrueKeyword || (ts.isStringLiteralLike(allowed) && allowed.text === '*')) {
            record('PERMISSIVE_CORS', node.parent, { sink: `origin: ${allowed.kind === ts.SyntaxKind.TrueKeyword ? 'true' : "'*'"}`, detail: null });
          }
        }
      }
    } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = node.left;
      const property = ts.isPropertyAccessExpression(left) ? left.name.text : null;
      if (property && HTML_PROPERTIES.has(property) && !isConstant(node.right) && !SANITIZER.test(shortText(node.right, source))) {
        record('HTML_INJECTION', node, { sink: property, detail: builtBy(node.right) });
      }
      if (property === 'NODE_TLS_REJECT_UNAUTHORIZED') {
        const value = unwrap(node.right);
        if ((ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) && value.text.trim() === '0') record('TLS_VERIFICATION_DISABLED', node, { sink: 'NODE_TLS_REJECT_UNAUTHORIZED = 0', detail: null });
      }
      checkNamedSecret(property ?? (ts.isIdentifier(left) ? left.text : null), node.right, node);
    } else if (ts.isJsxAttribute(node) && nameText(node.name as ts.Identifier, source) === 'dangerouslySetInnerHTML') {
      const initializer = node.initializer;
      const expression = initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
      const object = expression ? unwrap(expression) : undefined;
      const html = object && ts.isObjectLiteralExpression(object) ? object.properties.find((p) => ts.isPropertyAssignment(p) && nameText(p.name, source) === '__html') : undefined;
      const value = html && ts.isPropertyAssignment(html) ? html.initializer : object;
      if (value && !isConstant(value) && !SANITIZER.test(shortText(value, source))) record('HTML_INJECTION', node, { sink: 'dangerouslySetInnerHTML', detail: builtBy(value) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  facts.sort((a, b) => a.line - b.line);
  return { facts, truncated };
}
