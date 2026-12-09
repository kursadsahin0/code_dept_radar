import { Check } from 'lucide-react';
import Link from 'next/link';

import { CtaSection } from '@/components/marketing/cta-section';
import { FaqList } from '@/components/marketing/faq-list';
import { PageHero, Section } from '@/components/marketing/section';
import { Button } from '@/components/ui/button';
import { FREE_PLAN } from '@/content/plans';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({
  title: 'Pricing',
  description: 'Code Debt Radar is free to use. Every feature is included, with no billing.',
  path: '/pricing',
});

const PRICING_FAQ = [
  {
    question: 'Is Code Debt Radar really free?',
    answer: 'Yes. Every feature is free to use right now, and there is no way to pay — no credit card is asked for.',
  },
  {
    question: 'Will it stay free?',
    answer: 'Paid plans may be introduced later. If that happens, it will be announced in advance and nothing will be charged without your explicit agreement.',
  },
] as const;

export default async function PricingPage() {
  const { t } = await getI18n();
  const plan = FREE_PLAN;
  return (
    <>
      <PageHero eyebrow={t('Pricing')} title={t('Free while we grow.')} description={t('Code Debt Radar is free to use. Every feature is included, with no billing and no credit card.')} />
      <Section id="plans" aria-label={t('Plans')}>
        <div className="mx-auto flex max-w-md flex-col rounded-xl border border-accent/60 bg-surface p-6 shadow-[0_0_0_1px_var(--color-accent-subtle)]">
          <h2 className="text-heading text-fg">{t(plan.name)}</h2>
          <p className="mt-1 text-label font-normal text-fg-muted">{t(plan.tagline)}</p>
          <p className="mt-6 text-label text-fg">{t(plan.priceNote)}</p>
          <Button asChild variant="primary" size="lg" className="mt-6">
            <Link href={plan.cta.href}>{t(plan.cta.label)}</Link>
          </Button>
          <ul className="mt-6 flex flex-col gap-2.5 border-t border-border-subtle pt-6">
            {plan.features.map((f) => (
              <li key={f} className="flex gap-2.5 text-label font-normal text-fg">
                <Check className="mt-0.5 size-4 shrink-0 text-success-text" aria-hidden />
                {t(f)}
              </li>
            ))}
          </ul>
        </div>
      </Section>
      <Section id="pricing-faq" title={t('Pricing questions')} className="border-t border-border-subtle" containerClassName="max-w-prose">
        <FaqList items={PRICING_FAQ} />
      </Section>
      <CtaSection />
    </>
  );
}
