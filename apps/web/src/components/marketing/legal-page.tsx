import { TriangleExclamationPoint } from 'lucide-react';
import type { ReactNode } from 'react';

import { Container } from './section';
import { getI18n } from '@/lib/i18n/server';

export type LegalSection = { id: string; title: string; body: ReactNode };

/**
 * Layout for DRAFT legal documents. The draft banner is part of the layout so it cannot be forgotten:
 * these texts have not been reviewed by a lawyer and name no legal entity (none has been decided).
 */
export async function LegalPage({ title, summary, sections }: { title: string; summary: string; sections: readonly LegalSection[] }) {
  const { t } = await getI18n();
  return (
    <Container className="max-w-prose py-16 md:py-20">
      <div role="note" className="mb-10 flex gap-3 rounded-lg border border-warning/30 bg-warning-subtle px-4 py-3">
        <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden />
        <div>
          <p className="text-label text-warning-text">{t('Draft — not legally binding')}</p>
          <p className="mt-0.5 text-label font-normal text-fg-muted">
            {t('This document is a working draft for a product in development. It has not been reviewed by legal counsel, and the operating entity, governing law and contact details have not been determined. It will be replaced before launch.')}
          </p>
        </div>
      </div>
      <h1 className="text-display text-fg">{title}</h1>
      <p className="mt-4 text-body-lg text-fg-muted">{summary}</p>
      <nav aria-label={t('Sections')} className="mt-8 rounded-lg border border-border bg-surface p-4">
        <ol className="grid list-decimal gap-1 pl-5 text-label font-normal text-fg-muted marker:text-fg-subtle sm:grid-cols-2">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="focus-ring rounded-xs hover:text-fg">
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="mt-12 flex flex-col gap-10">
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-24">
            <h2 id={`${s.id}-title`} className="text-heading text-fg">
              {i + 1}. {s.title}
            </h2>
            <div className="mt-3 flex flex-col gap-3 text-body text-fg-muted [&_li]:ml-5 [&_li]:list-disc [&_strong]:font-medium [&_strong]:text-fg">
              {s.body}
            </div>
          </section>
        ))}
      </div>
    </Container>
  );
}
