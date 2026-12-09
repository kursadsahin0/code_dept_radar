import type { Availability } from './availability';

export type FeatureSlug =
  | 'technical-debt-detection'
  | 'complexity-analysis'
  | 'duplicate-code-detection'
  | 'dead-code-detection'
  | 'maintainability-insights'
  | 'dependency-analysis'
  | 'historical-tracking'
  | 'actionable-reports';

export type Feature = {
  slug: FeatureSlug;
  title: string;
  /** One sentence for cards. */
  summary: string;
  /** Paragraph for the features page. */
  description: string;
  benefits: readonly string[];
  useCase: { title: string; body: string };
  availability: Availability;
  /** Extra scope notes, e.g. what is planned beyond the first release. */
  scopeNote?: string;
};

/** The eight core capabilities. Order is the order shown on the site. */
export const FEATURES: readonly Feature[] = [
  {
    slug: 'technical-debt-detection',
    title: 'Technical debt detection',
    summary: 'One normalized list of debt items — every finding tied to a rule, a file and a line.',
    description:
      'Every analyzer produces findings in the same shape: category, severity, confidence, location, explanation, suggested fix and an estimated remediation effort. Findings are tracked across analyses by a stable fingerprint, so moving code around does not create “new” issues, and your triage decisions stick.',
    benefits: [
      '24 rules — debt and security — in one consistent issue model',
      'Severity and confidence on every finding — heuristic rules are labeled as such',
      'Acknowledge, resolve or ignore issues; decisions persist across analyses',
    ],
    useCase: {
      title: 'Taking over an unfamiliar codebase',
      body: 'A developer joining a project sees where problems cluster before touching anything, and which files carry the most remediation effort.',
    },
    availability: 'launch',
  },
  {
    slug: 'complexity-analysis',
    title: 'Code complexity analysis',
    summary: 'Cyclomatic complexity, nesting, parameters and conditions per function, with thresholds you control.',
    description:
      'Functions are measured with cyclomatic complexity (independent paths), alongside length, parameter count, nesting depth and complex conditions. Thresholds are configurable per project, and severity grows when a function exceeds several limits at once.',
    benefits: [
      'Find the functions that are hardest to test and change',
      'Critical above a second, higher threshold',
      'Per-project thresholds and rule toggles',
    ],
    useCase: {
      title: 'Planning a refactor',
      body: 'A tech lead ranks the most complex functions in a service and scopes refactoring work by estimated effort instead of gut feeling.',
    },
    availability: 'launch',
  },
  {
    slug: 'duplicate-code-detection',
    title: 'Duplicate code detection',
    summary: 'Whole functions copied with renamed variables or changed literals, grouped together.',
    description:
      'Function bodies are compared as normalized token sequences, so copies with renamed variables or changed literals still match. All copies of a function form one issue that lists every location.',
    benefits: [
      'Catch copy-paste that drifted apart through renames',
      'One issue per group of copies, with every location listed',
      'Minimum size is configurable to avoid trivial matches',
    ],
    useCase: {
      title: 'Consolidating shared logic',
      body: 'A team finds the same validation logic implemented in three services and extracts it once.',
    },
    availability: 'launch',
    scopeNote: 'Whole functions only; smaller fragments and near-duplicates are not detected.',
  },
  {
    slug: 'dead-code-detection',
    title: 'Dead code detection',
    summary: 'Unused exports, unreferenced files and unreachable statements — with honest confidence levels.',
    description:
      'A module graph built from imports and exports reveals exports nothing uses and files nothing reaches. Because dynamic imports and framework conventions can make code look unused, every dead-code finding carries a confidence level, and low-confidence findings are kept out of the score by default.',
    benefits: [
      'Delete code with evidence instead of guesswork',
      'Framework entry points (such as Next.js routes) are understood',
      'Confidence levels make uncertainty explicit',
    ],
    useCase: {
      title: 'Shrinking a legacy module',
      body: 'Before a migration, a developer removes exports that no file imports, reducing what has to be ported.',
    },
    availability: 'planned',
    scopeNote: 'Available today: unreachable statements, unused imports and unused local variables. Unused exports and files are planned.',
  },
  {
    slug: 'maintainability-insights',
    title: 'Maintainability insights',
    summary: 'A 0–100 debt score you can trace back to individual issues.',
    description:
      'Each analysis gets a debt score from 0 to 100, calculated from the detected issues relative to the size of the analyzed code. The score is explainable: it can be traced through category and rule down to the issues behind it, and the method is versioned so trends stay comparable. When there is too little code to judge, no score is given.',
    benefits: [
      'A single number for stakeholders, backed by evidence for engineers',
      'Breakdowns by category, severity and file',
      'Versioned scoring — no silent changes to your history',
    ],
    useCase: {
      title: 'Reporting code health to stakeholders',
      body: 'An engineering manager shows the score and its top contributors in a planning meeting, then links to the issues behind it.',
    },
    availability: 'launch',
  },
  {
    slug: 'dependency-analysis',
    title: 'Dependency analysis',
    summary: 'Known vulnerabilities, deprecated packages and badly outdated versions from your lockfiles.',
    description:
      'Manifests and lockfiles are read as data — nothing is ever installed. Resolved versions are checked against the public OSV vulnerability database and package registries for advisories, deprecations and versions that are several majors behind.',
    benefits: [
      'Vulnerabilities and deprecations next to the rest of your debt',
      'Read-only: no install scripts are run',
      'Direct and transitive dependencies distinguished',
    ],
    useCase: {
      title: 'Keeping dependencies healthy',
      body: 'A team spots a deprecated package and a vulnerable transitive dependency during routine analysis, before a security review does.',
    },
    availability: 'planned',
    scopeNote: 'Not available yet: no package scanning exists today. npm will come first.',
  },
  {
    slug: 'historical-tracking',
    title: 'Historical tracking',
    summary: 'See what changed between analyses: new, resolved and reopened issues, and the trend.',
    description:
      'Each analysis is kept with its summary, so you can follow debt, score and issue counts over time. Issue lifecycle events show exactly when something appeared, was fixed or came back.',
    benefits: [
      'Know whether you are winning — release over release',
      '“New since last run” and “fixed since last run” views',
      'Every analysis is kept for the history',
    ],
    useCase: {
      title: 'Proving a cleanup sprint worked',
      body: 'After a refactoring sprint, the team compares two analyses and sees 40 resolved issues and a score that rose from 62 to 74.',
    },
    availability: 'launch',
  },
  {
    slug: 'actionable-reports',
    title: 'Actionable reports',
    summary: 'Export findings for your tools and share a clear summary with your team or client.',
    description:
      'Generate reports from your analyses: a formatted PDF with the score, charts and main findings to share with your team or client, and CSV or JSON files for spreadsheets, scripts and other tools.',
    benefits: [
      'PDF reports with cover, contents, charts and findings',
      'CSV and JSON exports for spreadsheets and scripts',
      'Every exported issue includes its rule, location and suggestion',
    ],
    useCase: {
      title: 'Quoting refactoring work',
      body: 'A freelancer exports the issues of a client codebase with effort estimates and uses them to scope a proposal.',
    },
    availability: 'launch',
  },
];

export const LANGUAGE_SUPPORT: readonly { name: string; availability: Availability; note: string }[] = [
  { name: 'TypeScript', availability: 'launch', note: 'Including TSX' },
  { name: 'JavaScript', availability: 'launch', note: 'Including JSX' },
  { name: 'React', availability: 'launch', note: 'JSX and TSX components' },
  { name: 'Vue', availability: 'launch', note: 'Script blocks of single-file components' },
  { name: 'Python', availability: 'planned', note: 'Next language' },
  { name: 'Go', availability: 'planned', note: '' },
  { name: 'Java', availability: 'planned', note: '' },
  { name: 'PHP', availability: 'planned', note: '' },
];
