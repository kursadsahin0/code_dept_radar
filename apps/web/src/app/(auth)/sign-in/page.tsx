import { Layers3, Radar, ShieldCheck } from 'lucide-react';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { AuthCard } from '@/components/auth/auth-card';
import { safeNextPath } from '@/lib/app-routes';
import { getSession } from '@/server/auth/session';
import { SignInForm } from './sign-in-form';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({ title: 'Sign in', description: 'Sign in to Code Debt Radar.', path: '/sign-in', noIndex: true });

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { t } = await getI18n();
  const next = safeNextPath(typeof params.next === 'string' ? params.next : null);
  if (await getSession()) redirect(next);

  const highlights: { icon: ReactNode; title: string; body: string; tone: string }[] = [
    { icon: <Radar className="size-4" aria-hidden />, title: t('Find the debt that matters'), body: t('Complexity, duplication, dead code and risky patterns, ranked by severity and effort.'), tone: 'bg-accent-subtle text-accent-text' },
    { icon: <Layers3 className="size-4" aria-hidden />, title: t('Track it over time'), body: t('Every analysis is compared with the last, so you see what got better and what slipped.'), tone: 'bg-success-subtle text-success-text' },
    { icon: <ShieldCheck className="size-4" aria-hidden />, title: t('Read-only by design'), body: t('Repository code is only read as text. Nothing is installed, built or executed.'), tone: 'bg-warning-subtle text-warning-text' },
  ];

  const nextSteps = [
    { title: t('Choose your Google account'), body: t('We use it to identify you. No password is stored.') },
    { title: t('Your workspace is created'), body: t('A personal organization is set up for you on first sign-in.') },
    { title: t('Connect a repository'), body: t('Add a GitHub repository or a public URL and run your first analysis.') },
  ];

  return (
    <div className="mx-auto grid w-full max-w-6xl items-start gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-14 lg:pt-8">
      <section className="hidden lg:block" aria-label={t('About Code Debt Radar')}>
        <p className="text-caption font-medium tracking-widest text-accent-text uppercase">{t('Technical debt, measured')}</p>
        <h2 className="mt-3 text-display text-fg">{t('See where your code debt really is.')}</h2>
        <p className="mt-4 max-w-md text-body-lg text-fg-muted">{t('Connect a repository and get a debt score, prioritized issues and a trend you can act on.')}</p>
        <ul className="mt-10 flex flex-col gap-5">
          {highlights.map((item) => (
            <li key={item.title} className="flex gap-4">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${item.tone}`}>{item.icon}</span>
              <span className="flex flex-col gap-0.5">
                <span className="text-label font-medium text-fg">{item.title}</span>
                <span className="text-label font-normal text-fg-muted">{item.body}</span>
              </span>
            </li>
          ))}
        </ul>

      </section>

      <div className="flex flex-col gap-4">
        <AuthCard className="max-w-none" brand brandLabel={t('Code Debt Radar')} title={t('Sign in')} description={t('Sign in with your Google account to continue.')}>
          <SignInForm next={next} />
          <div className="mt-6 border-t border-border-subtle pt-5">
            <p className="text-caption font-medium tracking-wide text-fg-subtle uppercase">{t('What happens next')}</p>
            <ol className="mt-3 flex flex-col gap-3">
              {nextSteps.map((step, i) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-caption font-semibold text-accent-text">{i + 1}</span>
                  <span className="flex flex-col">
                    <span className="text-label font-medium text-fg">{step.title}</span>
                    <span className="text-caption font-normal text-fg-muted">{step.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </AuthCard>
        <p className="mx-auto max-w-sm text-center text-caption font-normal text-fg-subtle">
          {t('New accounts are created automatically on first sign-in. We only read your Google name, email and photo.')}
        </p>
      </div>
    </div>
  );
}