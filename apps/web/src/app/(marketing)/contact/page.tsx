import { Clock, MessageSquareText, ShieldCheck } from 'lucide-react';

import { Container, PageHero } from '@/components/marketing/section';
import { CONTACT_TOPICS, type ContactTopic } from '@/lib/contact-schema';
import { ContactForm } from './contact-form';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({
  title: 'Contact',
  description: 'Questions about Code Debt Radar, early access or pricing? Send a message.',
  path: '/contact',
});

const TOPIC_VALUES: readonly string[] = CONTACT_TOPICS.map((t) => t.value);

export default async function ContactPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t } = await getI18n();
  const { topic } = await searchParams;
  const initialSubject = typeof topic === 'string' && TOPIC_VALUES.includes(topic) ? (topic as ContactTopic) : '';

  return (
    <>
      <PageHero
        eyebrow={t('Contact')}
        title={t('Get in touch')}
        description={t('Questions about the product, early access or the planned pricing? Send a message.')}
      />
      <Container className="grid gap-12 py-16 lg:grid-cols-[1fr_20rem] lg:gap-16">
        <div className="rounded-xl border border-border bg-surface p-6 md:p-8">
          <ContactForm initialSubject={initialSubject} />
        </div>
        <aside className="flex flex-col gap-6">
          {[
            { icon: MessageSquareText, title: 'What to write about', body: 'Product questions, early access, pricing, feedback on this site or a privacy request.' },
            { icon: Clock, title: 'Response time', body: 'Code Debt Radar is in development, so there is no support service-level yet. Replies are best effort.' },
            { icon: ShieldCheck, title: 'Your data', body: 'Your name and email are used only to reply to your message. Do not send credentials or source code.' },
          ].map(({ icon: Icon, title, body }) => (
            <div key={title} className="flex gap-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-accent-text" aria-hidden />
              <div>
                <h2 className="text-label text-fg">{t(title)}</h2>
                <p className="mt-1 text-label font-normal text-fg-muted">{t(body)}</p>
              </div>
            </div>
          ))}
        </aside>
      </Container>
    </>
  );
}
