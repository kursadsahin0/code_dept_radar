import { Compass, Eye, Gauge, Lock, Scale, Wrench, type LucideIcon } from 'lucide-react';

import { CtaSection } from '@/components/marketing/cta-section';
import { Reveal } from '@/components/marketing/reveal';
import { PageHero, Section } from '@/components/marketing/section';
import { PRODUCT_STATUS_NOTE } from '@/content/availability';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({
  title: 'About',
  description: 'Why technical debt matters, why Code Debt Radar exists, and the principles it is built on.',
  path: '/about',
});

const PRINCIPLES: readonly { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Eye, title: 'Evidence over opinion', body: 'Every number links back to the issues that produced it. A score you cannot explain is a score you cannot act on.' },
  { icon: Scale, title: 'Honest about uncertainty', body: 'Heuristic findings carry a confidence level. Low-confidence results are shown, labeled, and kept out of the score by default.' },
  { icon: Lock, title: 'Your code stays yours', body: 'Code is read as text and analyzed statically, never executed. Only the results are stored.' },
  { icon: Wrench, title: 'Actionable by default', body: 'An issue is only useful if it says why it matters and how to fix it — and roughly how long that will take.' },
  { icon: Gauge, title: 'Stable over time', body: 'Scoring models are versioned and issues are fingerprinted, so trends stay comparable and triage decisions stick.' },
  { icon: Compass, title: 'Depth before breadth', body: 'One language done well beats eight done poorly. Languages are added when their analysis is reliable.' },
];

export default async function AboutPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHero
        eyebrow={t('About')}
        title={t('Making technical debt visible, so it can be managed.')}
        description={t('Code Debt Radar is a code quality platform in development. This page explains why it exists and how it is being built.')}
      />

      <Section id="why" eyebrow={t('Why it matters')} title={t('Debt is a cost you pay on every change.')}>
        <div className="grid gap-8 text-body-lg text-fg-muted md:grid-cols-2">
          <p>
            {t('Technical debt is not just messy code. It is the extra time every feature takes because the code around it is harder to understand, test and change than it needs to be. It compounds: each workaround makes the next one more likely.')}
          </p>
          <p>
            {t('Most teams know they have debt. What they lack is a shared, objective picture of where it is, how severe it is and whether it is getting better or worse — the information needed to justify fixing it.')}
          </p>
        </div>
      </Section>

      <Section id="purpose" eyebrow={t('Why Code Debt Radar')} title={t('A clear picture, not another wall of warnings.')} className="border-t border-border-subtle">
        <div className="grid gap-8 text-body-lg text-fg-muted md:grid-cols-2">
          <p>
            {t('Linters flag individual lines. Code Debt Radar looks at the codebase as a whole: complexity, duplication, structure and dependencies, combined into one issue model with an estimated effort to fix.')}
          </p>
          <p>
            {t('The goal is a tool that helps you decide what to fix first and shows whether the work paid off — useful to the developer refactoring a function and the manager planning a quarter.')}
          </p>
        </div>
      </Section>

      <Section id="principles" eyebrow={t('Philosophy')} title={t('Engineering principles')} className="border-t border-border-subtle">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PRINCIPLES.map(({ icon: Icon, title, body }, i) => (
            <Reveal key={title} delay={(i % 3) * 0.05}>
              <div className="h-full rounded-lg border border-border bg-surface p-5">
                <Icon className="size-5 text-accent-text" aria-hidden />
                <h3 className="mt-4 text-subheading text-fg">{t(title)}</h3>
                <p className="mt-1.5 text-label font-normal text-fg-muted">{t(body)}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section id="status" eyebrow={t('Project status')} title={t('Where things stand')} className="scroll-mt-24 border-t border-border-subtle">
        <div className="max-w-prose rounded-lg border border-border bg-surface p-6">
          <p className="text-body-lg text-fg">{t(PRODUCT_STATUS_NOTE)}</p>
          <p className="mt-3 text-body text-fg-muted">
            {t('Code Debt Radar analyzes TypeScript, JavaScript and Vue projects connected through GitHub. Throughout this site, capabilities are labeled “Available” when they work today, and “Planned” when they come later.')}
          </p>
        </div>
      </Section>

      <CtaSection />
    </>
  );
}
