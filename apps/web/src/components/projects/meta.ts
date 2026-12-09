import type { RepositorySyncStatus, RepositoryVisibility } from '@cdr/db/enums';

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'outline';

export const SYNC_STATUS_META: Record<RepositorySyncStatus, { label: string; tone: Tone }> = {
  NOT_SYNCED: { label: 'Not synced', tone: 'outline' },
  SYNCING: { label: 'Syncing', tone: 'accent' },
  SYNCED: { label: 'Synced', tone: 'success' },
  FAILED: { label: 'Sync failed', tone: 'danger' },
};

export const VISIBILITY_LABEL: Record<RepositoryVisibility, string> = { PUBLIC: 'Public', PRIVATE: 'Private', INTERNAL: 'Internal' };

export const PROVIDER_LABEL = { GITHUB: 'GitHub', GITLAB: 'GitLab', BITBUCKET: 'Bitbucket', OTHER: 'Other' } as const;
