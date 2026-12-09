import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';

import { PageHeader } from '@/components/app/page-header';
import { getI18n } from '@/lib/i18n/server';
import { getIntegrationOverview, listActiveConnections } from '@/modules/github/service';
import { getAppContext } from '@/server/auth/session';
import { NewProjectForm } from './new-project-form';

export async function generateMetadata() {
  return { title: (await getI18n()).t('New project') };
}

export default async function NewProjectPage() {
  const ctx = await getAppContext();
  const { t } = await getI18n();
  const [connections, integration] = await Promise.all([listActiveConnections(ctx.tenant), getIntegrationOverview(ctx.tenant)]);

  return (
    <>
      <Link href="/projects" className="focus-ring mb-3 inline-flex w-fit items-center gap-1 rounded-xs text-label text-fg-muted hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> {t('Projects')}
      </Link>
      <PageHeader title={t('New project')} description={t('A project belongs to {organization}. Creating one starts no analysis.', { organization: ctx.organization.name })} />
      <NewProjectForm
        connections={connections.map((c) => ({ id: c.id, accountLogin: c.accountLogin }))}
        github={{ configured: integration.configured, canManage: integration.canManage, inactiveConnections: integration.connections.length - connections.length }}
      />
    </>
  );
}
