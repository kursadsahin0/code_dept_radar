import { LegalPage, type LegalSection } from '@/components/marketing/legal-page';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';
import type { T } from '@/lib/i18n/translate';

export const generateMetadata = () => localizedMetadata({
  title: 'Terms of Service (draft)',
  description: 'Draft terms of service for Code Debt Radar.',
  path: '/terms',
});

const sections = (t: T): readonly LegalSection[] => [
  {
    id: 'status',
    title: t('Status of the service'),
    body: (
      <p>
        {t('Code Debt Radar is in early access and free to use; nothing can be purchased. These draft terms describe the intended rules for the service.')}
      </p>
    ),
  },
  {
    id: 'accounts',
    title: t('Accounts'),
    body: (
      <ul>
        <li>{t('You are responsible for activity under your account and for keeping your sign-in methods secure.')}</li>
        <li>{t('Organization owners control who can access their organization’s projects and results.')}</li>
      </ul>
    ),
  },
  {
    id: 'your-code',
    title: t('Your code and content'),
    body: (
      <ul>
        <li>{t('You keep all rights to your source code. You grant only the limited permission needed to analyze it and show you the results.')}</li>
        <li>{t('You may only connect repositories and upload code you are authorized to analyze.')}</li>
      </ul>
    ),
  },
  {
    id: 'acceptable-use',
    title: t('Acceptable use'),
    body: (
      <ul>
        <li>{t('Do not attempt to break out of, overload or probe the analysis environment.')}</li>
        <li>{t('Do not use the service to analyze code for unlawful purposes or to circumvent plan limits.')}</li>
      </ul>
    ),
  },
  {
    id: 'results',
    title: t('Analysis results'),
    body: (
      <p>
        {t('Results are produced by automated static analysis. Some rules are heuristic and can be wrong; findings are labeled with a confidence level. Results are guidance, not a guarantee of code quality, security or fitness for any purpose.')}
      </p>
    ),
  },
  {
    id: 'plans',
    title: t('Plans and billing'),
    body: <p>{t('Paid plans and prices have not been announced. Billing terms — payment, renewals, cancellations and refunds — will be added here before any paid plan is offered.')}</p>,
  },
  {
    id: 'termination',
    title: t('Suspension and termination'),
    body: <p>{t('You can delete your account from Profile settings; deletion removes your account and personal data as described in the privacy policy. Accounts that violate these terms may be suspended.')}</p>,
  },
  {
    id: 'liability',
    title: t('Warranty and liability'),
    body: <p>{t('The final terms will contain warranty disclaimers and liability limits appropriate to the applicable law. They are intentionally not drafted here until the operating entity and jurisdiction are determined.')}</p>,
  },
];

export default async function TermsPage() {
  const { t } = await getI18n();
  return <LegalPage title={t('Terms of Service')} summary={t('The intended rules for using Code Debt Radar. Working draft.')} sections={sections(t)} />;
}
