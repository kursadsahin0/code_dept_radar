import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getAppContext } from '@/server/auth/session';
import { DeleteAccountForm } from './delete-account-form';
import { ProfileForm } from './profile-form';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Profile') };
}

export default async function ProfileSettingsPage() {
  const { user } = await getAppContext();
  const { t } = await getI18n();
  return (
    <div className="flex flex-col gap-6">
    <Card>
      <CardHeader>
        <CardTitle>{t('Profile')}</CardTitle>
        <CardDescription>{t('How you appear to other members.')}</CardDescription>
      </CardHeader>
      <CardContent className="pb-4">
        <ProfileForm
          name={user.name}
          image={user.image ?? ''}
          email={user.email}
          emailBadge={
            <Badge tone={user.emailVerified ? 'success' : 'warning'} size="sm">
              {user.emailVerified ? t('Verified') : t('Not verified')}
            </Badge>
          }
        />
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>{t('Delete account')}</CardTitle>
        <CardDescription>{t('Permanently delete your account and personal data.')}</CardDescription>
      </CardHeader>
      <CardContent className="pb-4">
        <DeleteAccountForm email={user.email} />
      </CardContent>
    </Card>
    </div>
  );
}
