import {
  ArrowRight,
  Briefcase,
  Building2,
  CircleHelp,
  Copy,
  EyeOff,
  FileWarning,
  FolderGit2,
  GitPullRequest,
  Layers,
  Lightbulb,
  LockKeyhole,
  MapPin,
  Network,
  Scale,
  ShieldCheck,
  Sparkles,
  Timer,
  TrendingUp,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';

import { CodeSnippet } from '@/components/analysis/code-snippet';
import { SeverityBadge } from '@/components/analysis/severity';
import { FilePath } from '@/components/analysis/file-path';
import { Button } from '@/components/ui/button';
import { FAQ } from '@/content/faq';
import { FEATURES } from '@/content/features';
import { cn } from '@/lib/utils';
import { AvailabilityBadge } from './availability-badge';
import { FaqList } from './faq-list';
import { FEATURE_ICON, FeatureVisual } from './feature-visual';
import { DashboardPreview, HeroPreview } from './previews/dashboard-preview';
import { Reveal } from './reveal';
import { Container, Section } from './section';
import { getI18n } from '@/lib/i18n/server';

/* ───────────────────────────── Hero ───────────────────────────── */

export async function Hero() {
  const { t } = await getI18n();
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <div className="hero-glow pointer-events-none absolute inset-0" aria-hidden />
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden />
      <Container className="relative flex flex-col items-center pt-20 pb-16 text-center md:pt-28">
        <Link
          href="/about#status"
          className="focus-ring mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-surface/80 py-1 pr-3 pl-1 text-caption text-fg-muted hover:border-border-strong hover:text-fg"
        >
          <span className="rounded-full bg-accent-subtle px-2 py-0.5 text-micro font-medium text-accent-text">{t('Early access')}</span>
          {t('Free · TypeScript, JavaScript and Vue')}
          <ArrowRight className="size-3" aria-hidden />
        </Link>
        <h1 id="hero-title" className="max-w-4xl text-balance text-display text-fg md:text-display-lg">
          {t('Your Codebase Has a Story.')}{' '}
          <span className="bg-linear-to-r from-accent-text to-fg bg-clip-text text-transparent">{t('Discover Its Hidden Debt.')}</span>
        </h1>
        <p className="mt-6 max-w-2xl text-pretty text-body-lg text-fg-muted">
          {t('Identify technical debt, uncover code complexity, and build healthier software with actionable code quality insights.')}
        </p>
        <div className="animate-hero mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Button asChild variant="primary" size="lg">
            <Link href="/sign-up">
              {t('Start Analyzing')} <ArrowRight />
            </Link>
          </Button>
          <Button asChild variant="secondary" size="lg">
            <Link href="/features">{t('Explore Features')}</Link>
          </Button>
        </div>
        <p className="mt-4 text-caption text-fg-subtle">{t('Create an account, connect a repository and run your first analysis — free.')}</p>
      </Container>
      <Container className="relative pb-20 [animation-delay:120ms] animate-hero">
        <HeroPreview className="mx-auto max-w-5xl" />
      </Container>
    </section>
  );
}

/* ───────────────────────────── Principles strip (honest "social proof") ───────────────────────────── */

const PRINCIPLES: readonly { icon: LucideIcon; title: string; body: string }[] = [
  { icon: ShieldCheck, title: 'Static analysis only', body: 'Your code is parsed, never executed, built or installed.' },
  { icon: LockKeyhole, title: 'No copy of your code', body: 'Files are read as text for an analysis; only the results are stored.' },
  { icon: FolderGit2, title: 'Read-only access', body: 'Repository access is limited to reading the repositories you select.' },
  { icon: Scale, title: 'Explainable scores', body: 'Every score traces back to the individual issues behind it.' },
];

export async function PrinciplesStrip() {
  const { t } = await getI18n();
  return (
    <section aria-label={t('How Code Debt Radar treats your code')} className="border-y border-border-subtle bg-surface/50">
      <Container className="grid gap-px py-2 sm:grid-cols-2 lg:grid-cols-4">
        {PRINCIPLES.map(({ icon: Icon, title, body }) => (
          <div key={title} className="flex gap-3 px-2 py-6 lg:px-5">
            <Icon className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden />
            <div>
              <h2 className="text-label text-fg">{t(title)}</h2>
              <p className="mt-1 text-caption text-fg-muted">{t(body)}</p>
            </div>
          </div>
        ))}
      </Container>
    </section>
  );
}

/* ───────────────────────────── Problem ───────────────────────────── */

const PROBLEMS: readonly { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Layers, title: 'Debt accumulates quietly', body: 'Every shortcut is reasonable on its own. Together they slow every change.' },
  { icon: FileWarning, title: 'Code becomes hard to maintain', body: 'Long functions and deep nesting turn small fixes into risky edits.' },
  { icon: Network, title: 'Complexity grows unexpectedly', body: 'A function gains one branch at a time until nobody wants to touch it.' },
  { icon: Copy, title: 'Duplicates drift apart', body: 'Copied logic gets fixed in one place and stays broken in the others.' },
  { icon: EyeOff, title: 'Unused code lingers', body: 'Dead exports and files add noise, build time and false leads.' },
  { icon: GitPullRequest, title: 'Reviews get harder', body: 'Reviewers can only judge the diff, not the state of the code around it.' },
  { icon: CircleHelp, title: 'No one sees the whole picture', body: 'Without measurements, debt is a feeling — hard to prioritize, easy to postpone.' },
];

export async function ProblemSection() {
  const { t } = await getI18n();
  return (
    <Section
      id="problem"
      eyebrow={t('The problem')}
      title={t('Technical debt is invisible until it is expensive.')}
      description={t('Teams rarely decide to write unmaintainable code. It happens gradually — and without visibility, it is impossible to prioritize.')}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PROBLEMS.map(({ icon: Icon, title, body }, i) => (
          <Reveal key={title} delay={i * 0.04} className={cn(i === PROBLEMS.length - 1 && 'sm:col-span-2 lg:col-span-1')}>
            <div className="h-full rounded-lg border border-border-subtle bg-surface p-5">
              <Icon className="size-5 text-fg-muted" aria-hidden />
              <h3 className="mt-4 text-subheading text-fg">{t(title)}</h3>
              <p className="mt-1.5 text-label font-normal text-fg-muted">{t(body)}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

/* ───────────────────────────── Features grid ───────────────────────────── */

export async function FeaturesGrid() {
  const { t } = await getI18n();
  return (
    <Section
      id="features"
      eyebrow={t('Capabilities')}
      title={t('Everything you need to see your debt clearly.')}
      description={t('Eight capabilities, one consistent issue model. Each is labeled with its status: in development for the first release, or planned for after it.')}
      className="border-t border-border-subtle"
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {FEATURES.map((feature, i) => {
          const Icon = FEATURE_ICON[feature.slug];
          return (
            <Reveal key={feature.slug} delay={(i % 4) * 0.05}>
              <article className="group relative flex h-full flex-col gap-4 rounded-lg border border-border bg-surface p-5 transition-colors duration-(--duration-fast) hover:border-border-strong hover:bg-surface-hover has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring">
                <div className="flex items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-md border border-border bg-surface-elevated text-accent-text">
                    <Icon className="size-4.5" aria-hidden />
                  </span>
                  <AvailabilityBadge availability={feature.availability} />
                </div>
                <div>
                  <h3 className="text-subheading text-fg">
                    <Link href={`/features#${feature.slug}`} className="outline-none after:absolute after:inset-0">
                      {t(feature.title)}
                    </Link>
                  </h3>
                  <p className="mt-1.5 text-label font-normal text-fg-muted">{t(feature.summary)}</p>
                </div>
                <FeatureVisual slug={feature.slug} className="mt-auto" />
                <span className="inline-flex items-center gap-1 text-caption text-accent-text">
                  {t('Learn more')} <ArrowRight className="size-3 transition-transform duration-(--duration-fast) group-hover:translate-x-0.5" aria-hidden />
                </span>
              </article>
            </Reveal>
          );
        })}
      </div>
    </Section>
  );
}

/* ───────────────────────────── Product preview ───────────────────────────── */

export async function ProductPreviewSection() {
  const { t } = await getI18n();
  return (
    <Section
      id="product"
      eyebrow={t('Product preview')}
      title={t('One overview for the health of a codebase.')}
      description={t('Quality score, severity distribution, complexity, the files that need attention and how it all changes over time. Shown here with illustrative data.')}
      align="center"
      className="relative overflow-hidden border-t border-border-subtle"
    >
      <div className="hero-glow pointer-events-none absolute inset-x-0 top-40 h-[40rem]" aria-hidden />
      <Reveal className="relative">
        <DashboardPreview />
      </Reveal>
    </Section>
  );
}

/* ───────────────────────────── How it works (3 steps) ───────────────────────────── */

const STEPS = [
  { title: 'Connect a repository', body: 'Install the GitHub App on the repositories you choose, or add a public repository by URL.', icon: FolderGit2 },
  { title: 'Run an analysis', body: 'Code is read as text, parsed and measured — never executed.', icon: Timer },
  { title: 'Act on the findings', body: 'Prioritize by severity and effort, fix, and watch the trend improve with each analysis.', icon: TrendingUp },
] as const;

export async function HowItWorksSection() {
  const { t } = await getI18n();
  return (
    <Section
      id="how-it-works"
      eyebrow={t('How it works')}
      title={t('From repository to insight in three steps.')}
      className="border-t border-border-subtle"
    >
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map(({ title, body, icon: Icon }, i) => (
          <li key={title}>
            <Reveal delay={i * 0.08} className="h-full">
              <div className="relative h-full rounded-lg border border-border bg-surface p-6">
                <div className="flex items-center gap-3">
                  <span className="numeric flex size-8 items-center justify-center rounded-full border border-accent/40 bg-accent-subtle text-label text-accent-text">
                    {i + 1}
                  </span>
                  <Icon className="size-4.5 text-fg-muted" aria-hidden />
                </div>
                <h3 className="mt-5 text-subheading text-fg">{t(title)}</h3>
                <p className="mt-1.5 text-label font-normal text-fg-muted">{t(body)}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
      <div className="mt-8">
        <Button asChild variant="link">
          <Link href="/how-it-works">
            {t('See the full process')} <ArrowRight />
          </Link>
        </Button>
      </div>
    </Section>
  );
}

/* ───────────────────────────── Benefits ───────────────────────────── */

const AUDIENCES: readonly { icon: LucideIcon; title: string; points: readonly string[] }[] = [
  { icon: User, title: 'Individual developers', points: ['Understand an unfamiliar codebase fast', 'Find the riskiest functions before you change them', 'Show measurable improvement in your own projects'] },
  { icon: Users, title: 'Engineering teams', points: ['Shared view of debt across repositories', 'Triage decisions that persist across analyses', 'Catch new debt early, release over release'] },
  { icon: Briefcase, title: 'Agencies & freelancers', points: ['Audit a client codebase before quoting', 'Export findings with effort estimates', 'Demonstrate quality on hand-over'] },
  { icon: Building2, title: 'Engineering managers', points: ['One score stakeholders understand', 'Evidence for refactoring budget', 'Trends instead of anecdotes'] },
];

export async function BenefitsSection() {
  const { t } = await getI18n();
  return (
    <Section
      id="benefits"
      eyebrow={t('Who it is for')}
      title={t('Useful for whoever owns the code.')}
      className="border-t border-border-subtle"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {AUDIENCES.map(({ icon: Icon, title, points }, i) => (
          <Reveal key={title} delay={i * 0.05}>
            <div className="h-full rounded-lg border border-border bg-surface p-5">
              <Icon className="size-5 text-accent-text" aria-hidden />
              <h3 className="mt-4 text-subheading text-fg">{t(title)}</h3>
              <ul className="mt-3 flex flex-col gap-2">
                {points.map((p) => (
                  <li key={p} className="flex gap-2 text-label font-normal text-fg-muted">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
                    {t(p)}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

/* ───────────────────────────── Insight anatomy ───────────────────────────── */

const ANATOMY: readonly { icon: LucideIcon; q: string; a: string }[] = [
  { icon: FileWarning, q: 'What is wrong', a: 'buildInvoice() has a cyclomatic complexity of 48, against a threshold of 15.' },
  { icon: Lightbulb, q: 'Why it matters', a: 'Code this tangled is hard to test, and changes to it are a common source of regressions.' },
  { icon: MapPin, q: 'Where it is', a: 'src/billing/invoice-builder.ts, lines 112–187 — linked straight to the source.' },
  { icon: Sparkles, q: 'How severe', a: 'Critical: more than three times the threshold. Estimated effort to fix: 2 hours.' },
  { icon: Timer, q: 'How to fix it', a: 'Extract discount and tax rules into separate functions and replace nested conditions with early returns.' },
];

const SNIPPET = `export function buildInvoice(order, customer, opts) {
  if (order.items.length > 0) {
    for (const item of order.items) {
      if (item.discount) {
        if (customer.tier === 'gold' && !opts.skipTier) {
          // …nested rules continue for 70 lines
`;

export async function InsightSection() {
  const { t } = await getI18n();
  return (
    <Section
      id="insights"
      eyebrow={t('Actionable insights')}
      title={t('Every issue answers the questions that matter.')}
      description={t('Not just a rule ID and a line number. Each finding explains itself, so you can decide what to fix first.')}
      className="border-t border-border-subtle"
    >
      <div className="grid items-start gap-8 lg:grid-cols-[1.1fr_1fr] [&>*]:min-w-0">
        <Reveal>
          <figure className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-3">
              <SeverityBadge severity="CRITICAL" />
              <span className="text-label text-fg">{t('Cyclomatic complexity 48 (threshold 15)')}</span>
              <span className="ml-auto inline-flex items-center gap-1 rounded-xs bg-warning-subtle px-1.5 py-0.5 text-micro font-medium text-warning-text">
                {t('Illustrative example')}
              </span>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <FilePath path="src/billing/invoice-builder.ts" startLine={112} endLine={187} />
              <CodeSnippet code={SNIPPET} startLine={112} highlight={{ from: 112, to: 112 }} />
            </div>
            <figcaption className="sr-only">{t('Example issue detail for an overly complex function. Illustrative, not from a real repository.')}</figcaption>
          </figure>
        </Reveal>
        <dl className="flex flex-col divide-y divide-border-subtle">
          {ANATOMY.map(({ icon: Icon, q, a }, i) => (
            <Reveal key={q} delay={i * 0.05}>
              <div className="flex gap-4 py-4 first:pt-0">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface-elevated">
                  <Icon className="size-4 text-accent-text" aria-hidden />
                </span>
                <div>
                  <dt className="text-label text-fg">{t(q)}</dt>
                  <dd className="mt-1 text-label font-normal text-fg-muted">{t(a)}</dd>
                </div>
              </div>
            </Reveal>
          ))}
        </dl>
      </div>
    </Section>
  );
}

/* ───────────────────────────── FAQ ───────────────────────────── */

export async function FaqSection() {
  const { t } = await getI18n();
  return (
    <Section
      id="faq"
      eyebrow={t('FAQ')}
      title={t('Questions, answered honestly.')}
      className="border-t border-border-subtle"
      containerClassName="max-w-prose"
    >
      <FaqList items={FAQ} />
    </Section>
  );
}
