import type { SecurityFacts, SecurityKind } from '../../parsers/types';
import type { DebtFile, DebtSeverity, FileRule, RawFinding } from '../types';
import { PARSED, scopeIdentity } from './shared';

/*
 * Security rules. Each reports one code pattern that commonly leads to a vulnerability. They read the
 * syntax tree of one file without type information or data flow, so a finding says the pattern is
 * present, not that it is exploitable: whether input can reach it is for the reader to judge, and
 * the confidence says how certain the pattern itself is. Security findings are listed with the other
 * issues but do not change the debt score (docs/DEBT_SCORE_METHODOLOGY.md).
 */

/** Test code, fixtures and examples hold fake credentials on purpose. */
const TEST_PATH = /(^|\/)(__tests__|__mocks__|tests?|spec|fixtures?|mocks?|examples?|e2e)\/|\.(test|spec|stories)\.[cm]?[jt]sx?$/i;

const BUILT: Record<string, string> = {
  template: 'a template literal with substitutions',
  concatenation: 'string concatenation',
  variable: 'a value that is not a fixed string',
  fixed: 'a fixed string',
};

const HTML_VALUE: Record<string, string> = {
  template: 'a template literal with substitutions',
  concatenation: 'built by string concatenation',
  variable: 'not a fixed string',
  fixed: 'a fixed string',
};

type Describe = (fact: SecurityFacts, file: DebtFile) => { title: string; description: string; severity: DebtSeverity; strength: number } | null;

function securityRule(
  spec: Omit<FileRule, 'scope' | 'detect' | 'category' | 'languages' | 'thresholds' | 'maxSeverity'> & { kind: SecurityKind; maxSeverity?: DebtSeverity },
  describe: Describe,
): FileRule {
  const { kind, maxSeverity, ...rule } = spec;
  return {
    ...rule,
    category: 'SECURITY',
    languages: PARSED,
    thresholds: {},
    maxSeverity: maxSeverity ?? 'CRITICAL',
    scope: 'file',
    detect(file) {
      const findings: RawFinding[] = [];
      const seen = new Map<string, number>();
      for (const fact of file.facts.security) {
        if (fact.kind !== kind) continue;
        const text = describe(fact, file);
        if (!text) continue;
        // Identity survives moved lines: the function, the sink and the how-manyth occurrence in it.
        const base = `${scopeIdentity(fact.functionName)}:${fact.sink}:${fact.detail ?? ''}`;
        const index = (seen.get(base) ?? 0) + 1;
        seen.set(base, index);
        findings.push({
          filePath: file.path,
          startLine: fact.line,
          endLine: fact.endLine,
          symbol: fact.functionName,
          scopeLine: fact.functionLine,
          title: text.title,
          description: text.description,
          evidence: { sink: fact.sink, ...(fact.detail && fact.sink !== 'name' && fact.sink !== 'format' ? { argument: fact.detail } : {}), ...(fact.sink === 'format' && fact.detail ? { secretType: fact.detail } : {}), ...(fact.sink === 'name' && fact.detail ? { name: fact.detail } : {}) },
          severity: text.severity,
          aggravating: 0,
          strength: text.strength,
          identity: `${base}#${index}`,
        });
      }
      return findings;
    },
  };
}

const dynamic = (fact: SecurityFacts) => fact.detail === 'template' || fact.detail === 'concatenation';

export const evalUsage = securityRule(
  {
    kind: 'EVAL',
    id: 'security/eval',
    version: 1,
    name: 'Code built from strings',
    description: 'eval, new Function and string arguments to setTimeout or setInterval run text as code. Code that runs text can be made to run an attacker’s code.',
    detection: 'AST',
    certainty: 'DEFINITE',
    defaultSeverity: 'MEDIUM',
    effortWeight: 0.5,
    remediation: [
      'Replace the string with real code: a function, a lookup table or JSON.parse for data.',
      'Pass a function, not a string, to setTimeout and setInterval.',
      'If code must be generated, never include user input in it.',
    ],
    documentation: 'securityeval',
  },
  (fact) => ({
    title: `Dynamic code execution with ${fact.sink}`,
    description: dynamic(fact)
      ? `${fact.sink} runs a string as code, and the string here is built with ${BUILT[fact.detail ?? 'variable']}. If any part of it comes from user input, an attacker can run their own code.`
      : `${fact.sink} runs a string as code. The argument is ${BUILT[fact.detail ?? 'variable']}; code built from strings cannot be checked by tools and blocks a strict Content Security Policy.`,
    severity: dynamic(fact) ? 'HIGH' : fact.detail === 'variable' ? 'MEDIUM' : 'LOW',
    strength: dynamic(fact) ? 1 : 0.6,
  }),
);

export const commandInjection = securityRule(
  {
    kind: 'COMMAND_INJECTION',
    id: 'security/command-injection',
    version: 1,
    name: 'Shell command built at run time',
    description: 'child_process.exec and execSync run their command in a shell. A command that is not a fixed string can be extended with commands of an attacker’s choosing.',
    detection: 'AST_NAME',
    certainty: 'POTENTIAL',
    defaultSeverity: 'HIGH',
    effortWeight: 0.5,
    remediation: [
      'Use execFile or spawn with the program and its arguments as an array, without a shell.',
      'Validate every value that becomes part of a command against a list of allowed values.',
    ],
    documentation: 'securitycommand-injection',
  },
  (fact) => ({
    title: `Shell command built at run time in ${fact.sink}`,
    description: `${fact.sink} passes its command to a shell, and the command here is built with ${BUILT[fact.detail ?? 'variable']}. Input that reaches it can add shell commands of its own.`,
    severity: dynamic(fact) ? 'CRITICAL' : 'HIGH',
    strength: dynamic(fact) ? 1 : 0.6,
  }),
);

export const sqlInjection = securityRule(
  {
    kind: 'SQL_INJECTION',
    id: 'security/sql-injection',
    version: 1,
    name: 'SQL built from strings',
    description: 'SQL text assembled with template substitutions or string concatenation is not escaped. A value inserted this way can change what the query does.',
    detection: 'HEURISTIC',
    certainty: 'POTENTIAL',
    defaultSeverity: 'HIGH',
    effortWeight: 0.4,
    remediation: [
      'Pass values as query parameters (placeholders such as $1 or ?) instead of putting them in the SQL text.',
      'Use the tagged template of your client (for example sql`…` or Prisma.sql), which escapes values.',
      'Allow only known column and table names when they have to be dynamic.',
    ],
    documentation: 'securitysql-injection',
  },
  (fact) => ({
    title: `SQL query built from strings in ${fact.sink}`,
    description: `The SQL passed to ${fact.sink} is built with ${BUILT[fact.detail ?? 'variable']}. Values inserted this way are not escaped and can change the query.`,
    severity: dynamic(fact) ? 'HIGH' : 'MEDIUM',
    strength: dynamic(fact) ? 0.9 : 0.6,
  }),
);

export const htmlInjection = securityRule(
  {
    kind: 'HTML_INJECTION',
    id: 'security/html-injection',
    version: 1,
    name: 'HTML inserted without escaping',
    description: 'innerHTML, outerHTML, document.write, insertAdjacentHTML and dangerouslySetInnerHTML insert their value as HTML. A value that contains user input can inject scripts (cross-site scripting).',
    detection: 'AST',
    certainty: 'POTENTIAL',
    defaultSeverity: 'MEDIUM',
    effortWeight: 0.4,
    remediation: [
      'Insert text with textContent, or let the framework render it, so it is escaped.',
      'If HTML is required, sanitize it first with a maintained library such as DOMPurify.',
    ],
    documentation: 'securityhtml-injection',
  },
  (fact) => ({
    title: `HTML inserted without escaping through ${fact.sink}`,
    description: `The value written as HTML through ${fact.sink} is ${HTML_VALUE[fact.detail ?? 'variable']}. If it can contain user input, it can inject scripts (cross-site scripting).`,
    severity: dynamic(fact) ? 'HIGH' : 'MEDIUM',
    strength: dynamic(fact) ? 0.9 : 0.6,
  }),
);

export const weakCrypto = securityRule(
  {
    kind: 'WEAK_CRYPTO',
    id: 'security/weak-crypto',
    version: 1,
    name: 'Weak cryptographic algorithm',
    description: 'MD5, SHA-1, DES, RC4, ECB mode and crypto.createCipher are broken or misused easily. They must not protect passwords, signatures or confidential data.',
    detection: 'AST',
    certainty: 'POTENTIAL',
    defaultSeverity: 'MEDIUM',
    maxSeverity: 'HIGH',
    effortWeight: 0.3,
    remediation: [
      'Hash with SHA-256 or stronger; store passwords with bcrypt, scrypt or Argon2.',
      'Encrypt with AES-256-GCM through createCipheriv and a random IV for every message.',
      'A weak hash used only as a checksum for caching can stay; mark the issue as ignored with that reason.',
    ],
    documentation: 'securityweak-crypto',
  },
  (fact) => ({
    title: `Weak cryptographic algorithm: ${fact.sink}`,
    description: `${fact.sink} uses an algorithm or mode that is no longer considered secure. It must not protect passwords, signatures or confidential data.`,
    severity: fact.detail === 'cipher' ? 'MEDIUM' : 'LOW',
    strength: fact.detail === 'cipher' ? 0.9 : 0.6,
  }),
);

export const tlsVerificationDisabled = securityRule(
  {
    kind: 'TLS_VERIFICATION_DISABLED',
    id: 'security/tls-verification-disabled',
    version: 1,
    name: 'TLS certificate verification disabled',
    description: 'rejectUnauthorized: false, strictSSL: false and NODE_TLS_REJECT_UNAUTHORIZED = 0 make connections accept any certificate.',
    detection: 'AST',
    certainty: 'DEFINITE',
    defaultSeverity: 'HIGH',
    effortWeight: 0.3,
    remediation: [
      'Remove the setting so certificates are verified.',
      'For a private certificate authority, pass its certificate with the ca option instead.',
    ],
    documentation: 'securitytls-verification-disabled',
  },
  (fact) => ({
    title: `TLS certificate verification is disabled (${fact.sink})`,
    description: `With ${fact.sink}, connections accept any certificate, so an attacker on the network can read and change the traffic.`,
    severity: 'HIGH',
    strength: 1,
  }),
);

export const hardcodedSecret = securityRule(
  {
    kind: 'HARDCODED_SECRET',
    id: 'security/hardcoded-secret',
    version: 1,
    name: 'Secret in the source code',
    description: 'A string has the format of a known credential, or a fixed value is assigned to a name used for secrets. Secrets in source code are visible to everyone with access to the repository and stay in its history.',
    detection: 'HEURISTIC',
    certainty: 'POTENTIAL',
    defaultSeverity: 'HIGH',
    effortWeight: 0.4,
    remediation: [
      'Revoke the secret and create a new one: it is already in the repository history.',
      'Read secrets from environment variables or a secret manager.',
      'Add a secret scanner to the pipeline so new secrets are caught before they are pushed.',
    ],
    documentation: 'securityhardcoded-secret',
  },
  (fact, file) => {
    if (fact.sink === 'format') {
      return {
        title: `Possible ${fact.detail} in the source code`,
        description: `A string in this file has the format of a ${fact.detail}. Secrets in source code are visible to everyone with access to the repository and stay in its history. The value is not stored by this analysis.`,
        severity: fact.severity ?? 'HIGH',
        strength: TEST_PATH.test(file.path) ? 0.5 : 1,
      };
    }
    // Names alone are weaker evidence; test code holds fake credentials on purpose.
    if (TEST_PATH.test(file.path)) return null;
    return {
      title: `Fixed value assigned to "${fact.detail}"`,
      description: `A fixed string is assigned to "${fact.detail}", a name used for secrets. Secrets in source code are visible to everyone with access to the repository and stay in its history. The value is not stored by this analysis.`,
      severity: 'MEDIUM',
      strength: 0.6,
    };
  },
);

export const insecureRandom = securityRule(
  {
    kind: 'INSECURE_RANDOM',
    id: 'security/insecure-random',
    version: 1,
    name: 'Predictable random values',
    description: 'Math.random is not cryptographically secure: its values can be predicted. It must not produce tokens, passwords, salts or other values that must not be guessed.',
    detection: 'AST_NAME',
    certainty: 'POTENTIAL',
    defaultSeverity: 'MEDIUM',
    maxSeverity: 'HIGH',
    effortWeight: 0.2,
    remediation: ['Use crypto.randomBytes, crypto.randomUUID or crypto.getRandomValues for values that must not be guessed.'],
    documentation: 'securityinsecure-random',
  },
  (fact) => ({
    title: `Math.random used for "${fact.detail}"`,
    description: `Math.random is not cryptographically secure: its values can be predicted. "${fact.detail}" looks like a value that must not be guessable.`,
    severity: 'MEDIUM',
    strength: 0.7,
  }),
);

export const permissiveCors = securityRule(
  {
    kind: 'PERMISSIVE_CORS',
    id: 'security/permissive-cors',
    version: 1,
    name: 'CORS allows every origin with credentials',
    description: 'A CORS configuration that accepts every origin and also allows credentials lets any website send requests with the user’s cookies and read the responses.',
    detection: 'AST',
    certainty: 'POTENTIAL',
    defaultSeverity: 'HIGH',
    effortWeight: 0.3,
    remediation: ['List the origins that may call the API instead of accepting all of them.', 'Allow credentials only for those listed origins.'],
    documentation: 'securitypermissive-cors',
  },
  (fact) => ({
    title: 'CORS allows every origin together with credentials',
    description: `The configuration sets ${fact.sink} and credentials: true. Any website can then send requests with the user’s cookies and read the responses.`,
    severity: 'HIGH',
    strength: 0.8,
  }),
);

export const SECURITY_RULES = [evalUsage, commandInjection, sqlInjection, htmlInjection, weakCrypto, tlsVerificationDisabled, hardcodedSecret, insecureRandom, permissiveCors] as const;
