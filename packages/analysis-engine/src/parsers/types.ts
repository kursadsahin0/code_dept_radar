import type { LanguageId } from '../vocabulary';

/** Metrics of one function, method, accessor, constructor or arrow function. */
export type FunctionMetrics = {
  name: string;
  /** 1-based line of the first token. */
  line: number;
  endLine: number;
  /** Lines from the first to the last token, inclusive. */
  length: number;
  /** Cyclomatic complexity (docs/ANALYSIS_METRICS.md). */
  complexity: number;
  /** Deepest nesting of control structures inside the function; 0 when it has none. */
  nestingDepth: number;
  parameters: number;
};

export type FunctionKind = 'function' | 'method' | 'constructor' | 'accessor' | 'arrow';

/** A function with what debt rules need beyond its metrics. */
export type FunctionFacts = FunctionMetrics & {
  kind: FunctionKind;
  /** Class the function is a direct member of, if any. */
  className: string | null;
  /** Tokens in the body (comments excluded). */
  bodyTokens: number;
  /**
   * Hash of the body's token sequence with identifiers numbered by first appearance and literal
   * values replaced by their kind. Equal hashes mean the same code up to renaming and literal
   * values. Null for bodies too short to be worth comparing.
   */
  bodyHash: string | null;
};

export type ClassFacts = {
  name: string;
  line: number;
  endLine: number;
  length: number;
  /** Methods, constructors and accessors with a body. */
  methodCount: number;
  propertyCount: number;
  /** Sum of the cyclomatic complexity of the class's own members. */
  totalComplexity: number;
};

/** The test of an `if`, loop or conditional expression that combines several logical operators. */
export type ConditionFacts = {
  line: number;
  endLine: number;
  construct: 'if' | 'while' | 'do' | 'for' | 'ternary';
  /** `&&`, `||` and `??` operators in the test, not counting nested functions. */
  operators: number;
  functionName: string | null;
  functionLine: number | null;
};

/** A numeric literal used directly in an expression inside a function (see docs/DEBT_RULES.md). */
export type MagicNumberFacts = { line: number; text: string; functionName: string; functionLine: number };

export type MarkerKind = 'TODO' | 'FIXME' | 'HACK' | 'XXX';
/** A marker word found in a comment. */
export type MarkerFacts = { line: number; kind: MarkerKind; text: string };

export type UnusedImportFacts = { line: number; name: string; module: string };
export type UnusedVariableFacts = { line: number; name: string; functionName: string; functionLine: number };

/** Statements that follow a `return`, `throw`, `break` or `continue` in the same block. */
export type UnreachableFacts = { line: number; endLine: number; after: 'return' | 'throw' | 'break' | 'continue'; functionName: string | null; functionLine: number | null };

export type SecurityKind = 'EVAL' | 'COMMAND_INJECTION' | 'SQL_INJECTION' | 'HTML_INJECTION' | 'WEAK_CRYPTO' | 'TLS_VERIFICATION_DISABLED' | 'HARDCODED_SECRET' | 'INSECURE_RANDOM' | 'PERMISSIVE_CORS';

/**
 * A code pattern the security rules report (see docs/DEBT_RULES.md, "Security"). Never holds the
 * value of a secret: only what kind of secret it looks like, or the name it is assigned to.
 */
export type SecurityFacts = {
  kind: SecurityKind;
  line: number;
  endLine: number;
  /** The call, property or format involved, e.g. `eval()`, `innerHTML`, `format`. */
  sink: string;
  /** How the value is built (`template`, `concatenation`, `variable`, `fixed`), the secret kind or name, or null. */
  detail: string | null;
  /** Severity decided by the fact itself (secret formats). */
  severity?: 'HIGH' | 'CRITICAL';
  functionName: string | null;
  functionLine: number | null;
};

/**
 * Facts read from the syntax tree for debt detection. Every line number is a real source location
 * reported by the parser. A list is null when the parser cannot establish it for this kind of file
 * (for example unused imports in a Vue component, whose template is not analyzed).
 */
export type SourceFacts = {
  functions: FunctionFacts[];
  classes: ClassFacts[];
  conditions: ConditionFacts[];
  magicNumbers: MagicNumberFacts[];
  markers: MarkerFacts[];
  unusedImports: UnusedImportFacts[] | null;
  unusedVariables: UnusedVariableFacts[] | null;
  unreachable: UnreachableFacts[];
  security: SecurityFacts[];
  /** Distinct modules the file imports or requires. */
  importedModules: number;
  /** True when a list was cut at its per-file cap. */
  truncated: boolean;
};

/** What a parser reports for a file it parsed successfully. */
export type AstMetrics = {
  /** Lines holding at least one code token. */
  codeLines: number;
  /** Non-blank lines holding only comments. */
  commentLines: number;
  functionCount: number;
  classCount: number;
  importCount: number;
  exportCount: number;
  functions: FunctionMetrics[];
};

export type ParseFailure = {
  kind: 'SYNTAX_ERROR' | 'PARSER_ERROR';
  /** Short description without source code. */
  message: string;
  line: number | null;
};

export type ParseResult = { ok: true; metrics: AstMetrics; facts: SourceFacts } | { ok: false; error: ParseFailure };

/** Adapter every language parser implements. Parsers only read text: they never execute or import it. */
export interface LanguageParser {
  /** Identifier stored with each analyzed file, e.g. `typescript@6.0.3`. */
  readonly id: string;
  readonly languages: readonly LanguageId[];
  parse(file: { path: string; text: string }): ParseResult;
}
