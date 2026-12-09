import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { requireSession } from '@/server/auth/session';
import { db } from '@/server/db';
import { SessionList } from './session-list';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Security') };
}

export default async function SecuritySettingsPage() {
  const { session, user } = await requireSession();
  const { t } = await getI18n();
  // Only this user's live sessions; tokens are never selected or sent to the browser.
  const sessions = await db.session.findMany({
    where: { userId: user.id, expiresAt: { gt: new Date() } },
    select: { id: true, userAgent: true, ipAddress: true, createdAt: true, updatedAt: true, expiresAt: true },
    orderBy: { updatedAt: 'desc' },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Sessions')}</CardTitle>
        <CardDescription>{t('Devices currently signed in to your account. Sessions expire after 30 days.')}</CardDescription>
      </CardHeader>
      <CardContent className="pb-4">
        <SessionList
          currentId={session.id}
          sessions={sessions.map((s) => ({
            id: s.id,
            userAgent: s.userAgent ?? null,
            ipAddress: s.ipAddress ?? null,
            createdAt: s.createdAt.toISOString(),
            updatedAt: s.updatedAt.toISOString(),
          }))}
        />
      </CardContent>
    </Card>
  );
}
