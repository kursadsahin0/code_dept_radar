'use client';

import type { RepositorySyncStatus } from '@cdr/db/enums';

import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/lib/i18n/client';
import { SYNC_STATUS_META } from './meta';

/** Repository metadata sync state. A repository whose access was revoked says so instead. */
export function SyncStatusBadge({ status, revoked = false, connected = true }: { status: RepositorySyncStatus; revoked?: boolean; connected?: boolean }) {
  const { t } = useI18n();
  if (revoked) return <Badge tone="warning" size="sm" dot>{t('Access revoked')}</Badge>;
  if (!connected) return <Badge tone="outline" size="sm">{t('Reference only')}</Badge>;
  const meta = SYNC_STATUS_META[status];
  return <Badge tone={meta.tone} size="sm" dot>{t(meta.label)}</Badge>;
}
