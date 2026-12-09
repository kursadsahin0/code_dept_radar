'use client';

import { usePathname } from 'next/navigation';

import { Breadcrumb, type BreadcrumbItem } from '@/components/ui/breadcrumb';
import { segmentLabel } from './nav';
import { useI18n } from '@/lib/i18n/client';

/** Organization → section → page, derived from the URL. */
export function AppBreadcrumbs({ organizationName }: { organizationName: string }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const segments = pathname.split('/').filter(Boolean);
  const items: BreadcrumbItem[] = [{ label: organizationName, href: '/dashboard' }];
  segments.forEach((segment, index) => {
    const href = `/${segments.slice(0, index + 1).join('/')}`;
    // Record pages (/projects/<id>, /issues/<id>) show "Details" instead of a raw identifier.
    const isRecord = index === 1 && (segments[0] === 'projects' || segments[0] === 'issues');
    items.push({ label: isRecord ? t('Details') : t(segmentLabel(segment)), href: href === '/settings' ? '/settings/profile' : href });
  });
  return <Breadcrumb items={items} />;
}
