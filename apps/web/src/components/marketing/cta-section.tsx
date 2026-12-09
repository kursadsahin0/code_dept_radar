import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Container } from './section';
import { Reveal } from './reveal';
import { getI18n } from '@/lib/i18n/server';

/** Closing call to action shared by marketing pages. */
export async function CtaSection({
  title = 'Build Better Software. One Issue at a Time.',
  description = 'Code Debt Radar is free during early access. Connect a repository and run your first analysis, or tell us what you would like to see next.',
}: {
  title?: string;
  description?: string;
}) {
  const { t } = await getI18n();
  return (
    <section aria-labelledby="cta-title" className="py-20 md:py-28">
      <Container>
        <Reveal>
          <div className="relative overflow-hidden rounded-xl border border-border bg-surface px-6 py-16 text-center md:px-12">
            <div className="hero-glow pointer-events-none absolute inset-0" aria-hidden />
            <div className="hero-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden />
            <div className="relative mx-auto flex max-w-2xl flex-col items-center gap-5">
              <h2 id="cta-title" className="text-balance text-title text-fg md:text-display">
                {t(title)}
              </h2>
              <p className="text-pretty text-body-lg text-fg-muted">{t(description)}</p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild variant="primary" size="lg">
                  <Link href="/sign-up">
                    {t('Get Started')} <ArrowRight />
                  </Link>
                </Button>
                <Button asChild variant="secondary" size="lg">
                  <Link href="/contact">{t('Contact us')}</Link>
                </Button>
              </div>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
