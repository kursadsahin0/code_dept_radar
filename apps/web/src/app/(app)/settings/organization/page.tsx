import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getOrganization, listInvitations, listMembers } from '@/modules/organizations/service';
import { getAppContext } from '@/server/auth/session';
import { can, grantableRoles, ROLE_DESCRIPTION, ROLE_LABEL } from '@/server/authz/permissions';
import { isEmailDeliveryConfigured } from '@/server/email';
import { InviteForm } from './invite-form';
import { InvitationList } from './invitation-list';
import { MemberList } from './member-list';
import { OrganizationForm } from './organization-form';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata() {
  return { title: (await getI18n()).t('Organization') };
}

export default async function OrganizationSettingsPage() {
  const ctx = await getAppContext();
  const { t, f } = await getI18n();
  const { formatDate, formatInteger } = f;
  const canUpdate = can(ctx.role, 'organization:update');
  const canInvite = can(ctx.role, 'member:invite');
  const [organization, members, invitations] = await Promise.all([
    getOrganization(ctx.tenant),
    listMembers(ctx.tenant),
    canInvite ? listInvitations(ctx.tenant) : Promise.resolve([]),
  ]);
  const roles = grantableRoles(ctx.role).map((role) => ({ value: role, label: t(ROLE_LABEL[role]), description: t(ROLE_DESCRIPTION[role]) }));

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t('Organization')}</CardTitle>
          <CardDescription>
            {t('Your role here:')} <span className="text-fg">{t(ROLE_LABEL[ctx.role])}</span>. {t(ROLE_DESCRIPTION[ctx.role])}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 pb-4">
          <OrganizationForm name={organization.name} canEdit={canUpdate} />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-subtle pt-4 sm:grid-cols-4">
            {[
              [t('Type'), <Badge key="k" size="sm">{organization.kind === 'PERSONAL' ? t('Personal') : t('Team')}</Badge>],
              [t('Slug'), <span key="s" className="font-mono text-caption">{organization.slug}</span>],
              [t('Members'), formatInteger(organization._count.members)],
              [t('Created'), formatDate(organization.createdAt)],
            ].map(([term, value]) => (
              <div key={String(term)} className="flex min-w-0 flex-col gap-1">
                <dt className="text-caption text-fg-subtle">{term}</dt>
                <dd className="truncate text-label text-fg">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('Members')}</CardTitle>
          <CardDescription>{t('People with access to this organization: {count}.', { count: formatInteger(members.length) })}</CardDescription>
        </CardHeader>
        <CardContent className="pb-4">
          <MemberList
            currentUserId={ctx.user.id}
            canChangeRoles={can(ctx.role, 'member:change-role')}
            canRemove={can(ctx.role, 'member:remove')}
            actorIsOwner={ctx.role === 'OWNER'}
            canLeave={organization.kind !== 'PERSONAL'}
            roleOptions={(['OWNER', 'ADMIN', 'MEMBER'] as const).map((role) => ({ value: role, label: t(ROLE_LABEL[role]) }))}
            members={members.map((m) => ({ id: m.id, role: m.role, userId: m.user.id, name: m.user.name, email: m.user.email, image: m.user.image ?? null, joined: formatDate(m.createdAt) }))}
          />
        </CardContent>
      </Card>

      {canInvite ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('Invitations')}</CardTitle>
            <CardDescription>
              {isEmailDeliveryConfigured()
                ? t('Invitations are emailed and expire after 7 days.')
                : t('Email delivery is not configured, so invitations are not emailed. Copy the link shown after inviting and share it yourself. Links expire after 7 days.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5 pb-4">
            <InviteForm roles={roles} />
            <InvitationList invitations={invitations.map((i) => ({ id: i.id, email: i.email, role: t(ROLE_LABEL[i.role]), expires: formatDate(i.expiresAt) }))} />
          </CardContent>
        </Card>
      ) : (
        <p className="text-caption text-fg-subtle">{t('Only owners and admins can invite members or change organization settings.')}</p>
      )}
    </>
  );
}
