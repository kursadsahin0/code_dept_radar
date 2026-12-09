export type FaqItem = { question: string; answer: string };

/** Answers describe the product as it works today, and say clearly what is not available yet. */
export const FAQ: readonly FaqItem[] = [
  {
    question: 'What is technical debt?',
    answer:
      'Technical debt is the extra work created when code is harder to change than it needs to be — overly complex functions, duplicated logic, unused code, outdated dependencies. Like financial debt it compounds: each change to a messy area costs more than it should. Code Debt Radar makes that debt visible and estimates the effort to pay it down.',
  },
  {
    question: 'Which programming languages are supported?',
    answer:
      'TypeScript and JavaScript (including JSX and TSX) and the script blocks of Vue single-file components. Python, Go, Java and PHP are planned and will be added one at a time, each only once its analysis is reliable. Files in languages that are not supported are counted and reported, never silently ignored.',
  },
  {
    question: 'How does code analysis work?',
    answer:
      'Your code is read from GitHub as text at a pinned commit and inspected statically — it is never unpacked to disk, executed, built or installed. Findings are normalized into one issue model, scored, and compared with your previous analysis.',
  },
  {
    question: 'Is repository code stored?',
    answer:
      'No copy of your code is kept. Files are read for an analysis and only the results (issues, metrics, file paths) are stored. When you open an issue, the code around it is read from GitHub again at the analyzed commit and is not saved.',
  },
  {
    question: 'Can I analyze private repositories?',
    answer:
      'Yes, that is the main use case. Private GitHub repositories connect through a GitHub App that only requests read access to the repositories you select. Public repositories can also be added by URL. Uploading a code archive and GitLab support are planned.',
  },
  {
    question: 'Is there a free plan?',
    answer:
      'Yes. Code Debt Radar is free to use right now, with every feature included and no billing.',
  },
  {
    question: 'Can teams collaborate?',
    answer:
      'Yes. Projects belong to organizations, and members can be invited with roles (owner, admin, member). Triage decisions — such as acknowledging or ignoring an issue — are shared with the whole team. Finer-grained team access within an organization is planned.',
  },
  {
    question: 'Can I use Code Debt Radar today?',
    answer:
      'Yes. You can create an account, connect GitHub repositories, run analyses, explore issues, follow trends and generate reports — free of charge. Features on this site are labeled “Available” or “Planned”.',
  },
];
