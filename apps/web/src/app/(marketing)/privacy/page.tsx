import Link from 'next/link';

import { LegalPage, type LegalSection } from '@/components/marketing/legal-page';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';
import type { T } from '@/lib/i18n/translate';
import { rich } from '@/lib/i18n/rich';

export const generateMetadata = () => localizedMetadata({
  title: 'Privacy Policy (draft)',
  description: 'Draft privacy policy for Code Debt Radar: what data is processed, how source code is handled and what choices you have.',
  path: '/privacy',
});

const sections = (t: T): readonly LegalSection[] => [
  {
    id: 'scope',
    title: t('Scope'),
    body: (
      <p>
        {t('This draft describes how Code Debt Radar handles personal data and source code on this website and in the product. The product is in early access and free to use.')}
      </p>
    ),
  },
  {
    id: 'website',
    title: t('Data processed on this website'),
    body: (
      <>
        <p>{t('This website and app do not use analytics, advertising or tracking cookies.')}</p>
        <ul>
          <li>
            {rich(t('<strong>Session cookie</strong> — when you sign in, a strictly necessary, HTTP-only cookie keeps you signed in. It is not used for tracking.'), { strong: (text) => <strong>{text}</strong> })}
          </li>
          <li>
            {rich(t('<strong>Theme preference</strong> — your light/dark choice is stored in your browser’s local storage. It never leaves your device.'), { strong: (text) => <strong>{text}</strong> })}
          </li>
          <li>
            {rich(t('<strong>Contact form</strong> — if you send a message, your name, email address, subject and message are forwarded to the configured delivery endpoint solely so we can reply.'), { strong: (text) => <strong>{text}</strong> })}
          </li>
          <li>
            {rich(t('<strong>Server logs</strong> — the hosting provider may record technical request data (such as IP address and user agent) for security and operations.'), { strong: (text) => <strong>{text}</strong> })}
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'account-data',
    title: t('Account data'),
    body: (
      <p>
        {t('To run your account we process your name, email address, an optional avatar URL, the Google account identifier that Firebase Authentication issues for your sign-in (we store no password), organization memberships and roles, and session records (a hashed session token, IP address and browser user agent) so you can review and sign out of your sessions. You can delete your account and its personal data from Profile settings.')}
      </p>
    ),
  },
  {
    id: 'source-code',
    title: t('Source code'),
    body: (
      <>
        <ul>
          <li>{t('Source code is read from GitHub as text only for an analysis; no copy of it is kept.')}</li>
          <li>{t('Analysis results — issues, metrics, file paths and line numbers — are stored until you delete the project.')}</li>
          <li>{t('The code shown next to an issue is read from GitHub when you open it and is not stored.')}</li>
          <li>{t('Your code is never executed, and is not used to train machine-learning models.')}</li>
        </ul>
      </>
    ),
  },
  {
    id: 'sharing',
    title: t('Sharing and processors'),
    body: (
      <p>
        {t('We do not sell personal data. Infrastructure providers (hosting, database, email delivery) will process data on our behalf; the final list of processors will be published here before launch.')}
      </p>
    ),
  },
  {
    id: 'retention',
    title: t('Retention'),
    body: <p>{t('Contact messages are kept only as long as needed to handle your request. Account and analysis data will be kept for the life of the account and the history period of the plan, and deleted after account deletion.')}</p>,
  },
  {
    id: 'rights',
    title: t('Your choices and rights'),
    body: (
      <p>
        {rich(t('Self-service export and account deletion are planned. Until then, you can ask questions or make a privacy request through the <link>contact form</link>.'), {
          link: (text) => (
            <Link href="/contact?topic=privacy" className="text-accent-text underline-offset-4 hover:underline">
              {text}
            </Link>
          ),
        })}
      </p>
    ),
  },
  {
    id: 'changes',
    title: t('Changes to this draft'),
    body: <p>{t('This draft will change before launch. The final policy will state the operating entity, the applicable law and a dated version history.')}</p>,
  },
];

export default async function PrivacyPage() {
  const { t } = await getI18n();
  return <LegalPage title={t('Privacy Policy')} summary={t('How Code Debt Radar intends to handle personal data and source code. Working draft.')} sections={sections(t)} />;
}
