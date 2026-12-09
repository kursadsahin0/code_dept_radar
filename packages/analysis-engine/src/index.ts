/**
 * Code analysis engine: pure functions over bytes and text. It has no database, network or file
 * system access of its own and never executes the code it analyzes.
 */
export * from './vocabulary';
export { displayPath, safeRelativePath, stripArchiveRoot } from './paths';
export { ArchiveFormatError, ArchiveLimitError, readTar, type ArchiveLimit, type TarEntry, type TarEntryType, type TarHeader, type TarReadOptions } from './tar';
export { IgnoreMatcher, MAX_IGNORE_FILE_BYTES, parseIgnoreFile, parseIgnoreLine, type IgnoreRule, type IgnoreSource } from './ignore';
export { buildIgnoreMatcher, discoverEntry, filterFiles, isGitignorePath, planCandidates, type DiscoveredFile, type FileCandidate, type FilePlan, type IgnoreInputs } from './discovery';
export { countLines, inspectContent, type ContentInspection, type LineCounts } from './content';
export { analyzeFile, HIGH_COMPLEXITY_ABOVE, MAX_FUNCTIONS_PER_FILE, STRUCTURE_MIN_FUNCTIONS, skippedFile, type FileResult, type FileStatus } from './analyze-file';
export { MetricsCollector, type LanguageStat, type RepositoryMetrics } from './collector';
export { extractVueScripts, javaScriptParser, parserFor, typeScriptParser, vueParser, type AstMetrics, type ClassFacts, type ConditionFacts, type FunctionFacts, type FunctionKind, type FunctionMetrics, type LanguageParser, type MagicNumberFacts, type MarkerFacts, type MarkerKind, type ParseFailure, type ParseResult, type SecurityFacts, type SecurityKind, type SourceFacts, type UnreachableFacts, type UnusedImportFacts, type UnusedVariableFacts } from './parsers/index';
export { analyzeEcmaSource, dialectOfPath, TYPESCRIPT_VERSION, type EcmaDialect } from './parsers/ecma';
export * from './debt/index';
export { highlightLines, MAX_HIGHLIGHT_LINE_LENGTH, type HighlightLine, type HighlightToken, type TokenKind } from './highlight';
