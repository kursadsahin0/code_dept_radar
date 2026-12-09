import type { ReactNode } from 'react';

import { PageHeader } from '@/components/app/page-header';
import { SettingsNav } from './settings-nav';
import { getI18n } from '@/lib/i18n/server';

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t('Settings')} description={t('Manage your account and the active organization.')} />
      <SettingsNav />
      <div className="mt-6 flex max-w-3xl flex-col gap-6">{children}</div>
    </>
  );
}
