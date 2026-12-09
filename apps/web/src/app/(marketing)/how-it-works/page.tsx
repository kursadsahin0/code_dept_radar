import {
  ArrowDown,
  ArrowRight,
  Building2,
  Database,
  FolderGit2,
  Gauge,
  LayoutDashboard,
  ListChecks,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';

import { AvailabilityBadge } from '@/components/marketing/availability-badge';
import { CtaSection } from '@/components/marketing/cta-section';
import { Reveal } from '@/components/marketing/reveal';
import { PageHero, Section } from '@/components/marketing/section';
import type { Availability } from '@/content/availability';
import { cn } from '@/lib/utils';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({
  title: 'How It Works',
  description:
    'From account to improvement tracking: how Code Debt Radar connects to a repository, analyzes code without running it and turns findings into a prioritized plan.',
  path: '/how-it-works',
});

type Stage = {
  icon: LucideIcon;
  title: string;
  body: string;
  details: readonly { text: string; availability: Availability }[];
};

const STAGES: readonly Stage[] = [
  {
    icon: UserPlus,
    title: 'Create an account',
    body: 'Sign in with your Google account. Your personal workspace is created automatically.',
    details: [
      { text: 'Google sign-in', availability: 'launch' },
      { text: 'Sign in with GitHub', availability: 'planned' },
    ],
  },
  {
    icon: Building2,
    title: 'Create an organization and project',
    body: 'Projects live in an organization, so a team shares repositories, settings and triage decisions.',
    details: [
      { text: 'Roles: owner, admin and member', availability: 'launch' },
      { text: 'Team-level access within an organization', availability: 'planned' },
    ],
  },
  {
    icon: FolderGit2,
    title: 'Connect a repository',
    body: 'Install the GitHub App on the repositories you choose, or add a public repository by its URL. The app only requests read access to code and metadata.',
    details: [
      { text: 'GitHub (private and public repositories)', availability: 'launch' },
      { text: 'Upload a code archive instead', availability: 'planned' },
      { text: 'GitLab', availability: 'planned' },
    ],
  },
  {
    icon: SlidersHorizontal,
    title: 'Configure the analysis',
    body: 'Pick the branch, exclude paths such as generated code, and adjust thresholds or turn rules off.',
    details: [
      { text: 'Ignored paths, thresholds and rule toggles', availability: 'launch' },
      { text: 'Configuration file in the repository', availability: 'planned' },
    ],
  },
  {
    icon: Play,
    title: 'Run a scan',
    body: 'Start an analysis whenever you want. Files are read from GitHub as text at a pinned commit; they are never unpacked, installed, built or executed.',
    details: [
      { text: 'On demand', availability: 'launch' },
      { text: 'On push and on a schedule', availability: 'planned' },
    ],
  },
  {
    icon: ListChecks,
    title: 'Detect issues',
    body: 'The code is parsed and checked for complexity, size, duplication, dead code and code smells.',
    details: [
      { text: 'TypeScript, JavaScript, React and Vue', availability: 'launch' },
      { text: 'Dead code across files, dependency checks, more languages', availability: 'planned' },
    ],
  },
  {
    icon: Gauge,
    title: 'Interpret the results',
    body: 'Findings are combined into a 0–100 debt score, with breakdowns by category, severity and file.',
    details: [
      { text: 'Explainable, versioned scoring', availability: 'launch' },
      { text: 'Issue detail with explanation and suggested fix', availability: 'launch' },
    ],
  },
  {
    icon: TrendingUp,
    title: 'Track improvement',
    body: 'Each analysis is compared with the previous one: new, resolved and reopened issues, and the long-term trend.',
    details: [
      { text: 'History, trend charts and PDF, CSV and JSON reports', availability: 'launch' },
      { text: 'Email notifications', availability: 'planned' },
    ],
  },
];

const PIPELINE: readonly { icon: LucideIcon; title: string; note: string; accent?: boolean }[] = [
  { icon: FolderGit2, title: 'Your repository', note: 'GitHub' },
  { icon: ShieldCheck, title: 'Read-only analysis', note: 'Read as text · parse & measure · never executes code', accent: true },
  { icon: Database, title: 'Results', note: 'Issues & metrics · no copy of the source' },
  { icon: LayoutDashboard, title: 'Your dashboard', note: 'Scores, trends, issue lists' },
];

async function PipelineDiagram() {
  const { t } = await getI18n();
  return (
    <figure className="rounded-xl border border-border bg-surface p-5 md:p-8">
      <ol className="flex flex-col items-stretch gap-2 md:flex-row md:items-center">
        {PIPELINE.map(({ icon: Icon, title, note, accent }, i) => (
          <li key={title} className="flex flex-col items-center gap-2 md:flex-1 md:flex-row">
            <div
              className={cn(
                'flex w-full flex-1 flex-col items-center gap-2 rounded-lg border p-4 text-center',
                accent ? 'border-accent/50 bg-accent-subtle' : 'border-border bg-surface-elevated',
              )}
            >
              <Icon className={cn('size-5', accent ? 'text-accent-text' : 'text-fg-muted')} aria-hidden />
              <p className="text-label text-fg">{t(title)}</p>
              <p className="text-caption text-fg-muted">{t(note)}</p>
            </div>
            {i < PIPELINE.length - 1 ? (
              <>
                <ArrowDown className="size-4 text-fg-subtle md:hidden" aria-hidden />
                <ArrowRight className="hidden size-4 shrink-0 text-fg-subtle md:block" aria-hidden />
              </>
            ) : null}
          </li>
        ))}
      </ol>
      <figcaption className="mt-5 text-center text-caption text-fg-subtle">
        {t('Data flow of one analysis. Files are read as text and only structured results are stored.')}
      </figcaption>
    </figure>
  );
}

export default async function HowItWorksPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHero
        eyebrow={t('How it works')}
        title={t('From repository to a prioritized plan.')}
        description={t('Eight stages, from creating an account to tracking improvement. Labels show what is available today and what is planned.')}
      />

      <Section id="pipeline" eyebrow={t('Architecture')} title={t('Your code is analyzed, never run.')} description={t('Files are read as text with size and time limits. Nothing from your repository is installed, built or executed.')}>
        <PipelineDiagram />
      </Section>

      <Section id="stages" eyebrow={t('Step by step')} title={t('The full process')} className="border-t border-border-subtle">
        <ol className="relative flex flex-col gap-4 before:absolute before:top-4 before:bottom-4 before:left-5 before:w-px before:bg-border md:before:left-6">
          {STAGES.map(({ icon: Icon, title, body, details }, i) => (
            <li key={title} className="relative pl-14 md:pl-18">
              <span className="numeric absolute top-4 left-0 flex size-10 items-center justify-center rounded-full border border-border bg-surface-elevated text-label text-fg md:size-12">
                {i + 1}
              </span>
              <Reveal delay={0.02}>
                <div className="grid gap-4 rounded-lg border border-border bg-surface p-5 md:grid-cols-[1fr_auto] md:gap-8">
                  <div>
                    <div className="flex items-center gap-2">
                      <Icon className="size-4.5 text-accent-text" aria-hidden />
                      <h3 className="text-subheading text-fg">{t(title)}</h3>
                    </div>
                    <p className="mt-2 max-w-prose text-label font-normal text-fg-muted">{t(body)}</p>
                  </div>
                  <ul className="flex flex-col gap-2 md:w-80">
                    {details.map((d) => (
                      <li key={d.text} className="flex items-start justify-between gap-3 text-caption text-fg-muted">
                        <span>{t(d.text)}</span>
                        <AvailabilityBadge availability={d.availability} className="shrink-0" />
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </Section>

      <CtaSection />
    </>
  );
}
