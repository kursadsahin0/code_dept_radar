import { CtaSection } from '@/components/marketing/cta-section';
import {
  BenefitsSection,
  FaqSection,
  FeaturesGrid,
  Hero,
  HowItWorksSection,
  InsightSection,
  PrinciplesStrip,
  ProblemSection,
  ProductPreviewSection,
} from '@/components/marketing/home-sections';
import { site } from '@/lib/site';
import { localizedMetadata } from '@/lib/i18n/metadata';

export const generateMetadata = () => localizedMetadata({
  title: 'Find and reduce technical debt',
  description: site.description,
  path: '/',
});

export default function HomePage() {
  return (
    <>
      <Hero />
      <PrinciplesStrip />
      <ProblemSection />
      <FeaturesGrid />
      <ProductPreviewSection />
      <HowItWorksSection />
      <BenefitsSection />
      <InsightSection />
      <FaqSection />
      <CtaSection />
    </>
  );
}
