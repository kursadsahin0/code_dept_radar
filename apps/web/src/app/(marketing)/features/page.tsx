import { Check, Info } from 'lucide-react';
import type { ReactNode } from 'react';

import { DebtScore, RatingBadge } from '@/components/analysis/debt-score';
import { AvailabilityBadge } from '@/components/marketing/availability-badge';
import { CtaSection } from '@/components/marketing/cta-section';
import { FEATURE_ICON, FeatureVisual } from '@/components/marketing/feature-visual';
import { ComplexityHistogram } from '@/components/marketing/previews/charts';
import { PreviewCategoryPanel, PreviewIssueTable, PreviewTrendPanel } from '@/components/marketing/previews/dashboard-preview';
import { PreviewFrame, PreviewPanel } from '@/components/marketing/previews/preview-frame';
import { Reveal } from '@/components/marketing/reveal';
import { Container, PageHero, Section } from '@/components/marketing/section';
import { RATING_META } from '@/components/analysis/meta';
import { FEATURES, LANGUAGE_SUPPORT, type FeatureSlug } from '@/content/features';
import { PREVIEW_COMPLEXITY } from '@/content/preview-data';
import { cn } from '@/lib/utils';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({
  title: 'Features',
  description:
    'Technical debt detection, complexity analysis, duplicate and dead code detection, maintainability scoring, dependency analysis, history and reports — and what each includes at launch.',
  path: '/features',
});

/** Larger interface visualization per feature (illustrative data). */
async function FeatureInterface({ slug }: { slug: FeatureSlug }): Promise<ReactNode> {
  const { t } = await getI18n();
  switch (slug) {
    case 'technical-debt-detection':
      return <PreviewIssueTable />;
    case 'complexity-analysis':
      return (
        <PreviewPanel title={t('Complexity distribution')}>
          <ComplexityHistogram data={PREVIEW_COMPLEXITY} />
        </PreviewPanel>
      );
    case 'maintainability-insights':
      return (
        <PreviewPanel title={t('Maintainability')}>
          <div className="flex flex-col items-center gap-5 py-2 sm:flex-row">
            <DebtScore score={74} rating="B" size="lg" />
            <ul className="flex w-full flex-col gap-1.5">
              {(['A', 'B', 'C', 'D', 'E'] as const).map((r) => (
                <li key={r} className={cn('flex items-center gap-2 rounded-md px-2 py-1 text-caption', r === 'B' ? 'bg-surface-active text-fg' : 'text-fg-muted')}>
                  <RatingBadge rating={r} size="xs" />
                  {t(RATING_META[r].summary)}
                </li>
              ))}
            </ul>
          </div>
        </PreviewPanel>
      );
    case 'historical-tracking':
      return <PreviewTrendPanel />;
    case 'actionable-reports':
      return (
        <div className="flex flex-col gap-3">
          <PreviewCategoryPanel />
          <FeatureVisual slug={slug} />
        </div>
      );
    default:
      return (
        <PreviewPanel>
          <FeatureVisual slug={slug} className="border-0 bg-transparent p-0" />
        </PreviewPanel>
      );
  }
}

export default async function FeaturesPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHero
        eyebrow={t('Features')}
        title={t('See technical debt for what it is: measurable, locatable, fixable.')}
        description={t('Eight capabilities built on one issue model. Each section says what is available today and what is planned.')}
      >
        <nav aria-label={t('Features on this page')} className="mt-4 flex flex-wrap gap-2">
          {FEATURES.map((f) => (
            <a key={f.slug} href={`#${f.slug}`} className="focus-ring rounded-full border border-border bg-surface px-3 py-1 text-caption text-fg-muted hover:border-border-strong hover:text-fg">
              {t(f.title)}
            </a>
          ))}
        </nav>
      </PageHero>

      {FEATURES.map((feature, i) => {
        const Icon = FEATURE_ICON[feature.slug];
        const flipped = i % 2 === 1;
        return (
          <section
            key={feature.slug}
            id={feature.slug}
            aria-labelledby={`${feature.slug}-title`}
            className="scroll-mt-24 border-b border-border-subtle py-20"
          >
            <Container className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16 [&>*]:min-w-0">
              <div className={cn('flex flex-col gap-5', flipped && 'lg:order-2')}>
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-md border border-border bg-surface-elevated text-accent-text">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <AvailabilityBadge availability={feature.availability} />
                </div>
                <h2 id={`${feature.slug}-title`} className="text-title text-fg">
                  {t(feature.title)}
                </h2>
                <p className="text-body-lg text-fg-muted">{t(feature.description)}</p>
                <ul className="flex flex-col gap-2">
                  {feature.benefits.map((b) => (
                    <li key={b} className="flex gap-2.5 text-body text-fg">
                      <Check className="mt-1 size-4 shrink-0 text-success-text" aria-hidden />
                      {t(b)}
                    </li>
                  ))}
                </ul>
                <div className="rounded-lg border border-border-subtle bg-surface p-4">
                  <p className="text-caption font-medium text-fg-subtle uppercase">{t('Use case')}</p>
                  <h3 className="mt-1 text-subheading text-fg">{t(feature.useCase.title)}</h3>
                  <p className="mt-1 text-label font-normal text-fg-muted">{t(feature.useCase.body)}</p>
                </div>
                {feature.scopeNote ? (
                  <p className="flex gap-2 text-caption text-fg-muted">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    {t(feature.scopeNote)}
                  </p>
                ) : null}
              </div>
              <Reveal className={cn(flipped && 'lg:order-1')}>
                <PreviewFrame title={t(feature.title)} label={t('Interface preview for {feature}.', { feature: t(feature.title) })} bodyClassName="p-4">
                  <FeatureInterface slug={feature.slug} />
                </PreviewFrame>
              </Reveal>
            </Container>
          </section>
        );
      })}

      <Section
        id="languages"
        eyebrow={t('Language support')}
        title={t('TypeScript, JavaScript and Vue today. More, one at a time.')}
        description={t('Each language is added only when its analysis is reliable. Files in unsupported languages are counted and reported, never silently ignored.')}
        className="scroll-mt-24"
      >
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {LANGUAGE_SUPPORT.map((lang) => (
            <li key={lang.name} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
              <div>
                <p className="text-label text-fg">{lang.name}</p>
                {lang.note ? <p className="text-caption text-fg-subtle">{t(lang.note)}</p> : null}
              </div>
              <AvailabilityBadge availability={lang.availability} />
            </li>
          ))}
        </ul>
      </Section>

      <CtaSection />
    </>
  );
}
