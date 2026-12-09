import Link from 'next/link';

import { AuthCard } from '@/components/auth/auth-card';
import { FormAlert } from '@/components/auth/form-parts';
import { Button } from '@/components/ui/button';
import { findInvitation } from '@/modules/organizations/service';
import { ROLE_LABEL } from '@/server/authz/permissions';
import { getSession } from '@/server/auth/session';
import { AcceptInvitation } from './accept-invitation';
import { localizedMetadata } from '@/lib/i18n/metadata';
import { getI18n } from '@/lib/i18n/server';

export const generateMetadata = () => localizedMetadata({ title: 'Invitation', description: 'Join an organization.', path: '/invite', noIndex: true });

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { t } = await getI18n();
  const invitation = token.length >= 20 && token.length <= 100 ? await findInvitation(token) : null;
  const session = await getSession();
  const here = `/invite/${encodeURIComponent(token)}`;

  if (!invitation || invitation.state !== 'pending') {
    const title = !invitation ? t('Invitation not found') : invitation.state === 'expired' ? t('Invitation expired') : invitation.state === 'accepted' ? t('Invitation already accepted') : t('Invitation revoked');
    return (
      <AuthCard title={title}>
        <div className="flex flex-col gap-4">
          <FormAlert tone="warning">{t('Ask an administrator of the organization for a new invitation.')}</FormAlert>
          <Button asChild size="lg">
            <Link href={session ? '/dashboard' : '/sign-in'}>{session ? t('Go to dashboard') : t('Sign in')}</Link>
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t('Join {organization}', { organization: invitation.organizationName })} description={t('You were invited as {role} ({email}).', { role: t(ROLE_LABEL[invitation.role]), email: invitation.email })}>
      {!session ? (
        <div className="flex flex-col gap-3">
          <FormAlert tone="info">{t('Sign in with Google using {email} to accept.', { email: invitation.email })}</FormAlert>
          <Button asChild variant="primary" size="lg">
            <Link href={`/sign-in?next=${encodeURIComponent(here)}`}>{t('Sign in')}</Link>
          </Button>
        </div>
      ) : session.user.email.toLowerCase() !== invitation.email ? (
        <FormAlert tone="danger" title={t('Different account')}>
          {t('You are signed in as {current}, but this invitation is for {invited}. Sign out and sign in with the invited address.', { current: session.user.email, invited: invitation.email })}
        </FormAlert>
      ) : (
        <AcceptInvitation token={token} />
      )}
    </AuthCard>
  );
}
