import {
  Activity,
  Boxes,
  Bug,
  FileText,
  FolderGit2,
  History,
  LayoutDashboard,
  Scale,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = { href: string; label: string; icon: LucideIcon };
export type NavGroup = { label: string; items: NavItem[] };

/** Single source for sidebar, mobile nav, breadcrumbs and the ⌘K page list. */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/projects', label: 'Projects', icon: FolderGit2 },
    ],
  },
  {
    label: 'Analysis',
    items: [
      { href: '/analyses', label: 'Analyses', icon: Activity },
      { href: '/issues', label: 'Issues', icon: Bug },
      { href: '/technical-debt', label: 'Technical debt', icon: Scale },
      { href: '/dependencies', label: 'Dependencies', icon: Boxes },
    ],
  },
  {
    label: 'Insights',
    items: [
      { href: '/history', label: 'History', icon: History },
      { href: '/reports', label: 'Reports', icon: FileText },
    ],
  },
];

export const SETTINGS_ITEM: NavItem = { href: '/settings/profile', label: 'Settings', icon: Settings };

const LABELS: Record<string, string> = {
  settings: 'Settings',
  profile: 'Profile',
  security: 'Security',
  organization: 'Organization',
  integrations: 'Integrations',
  new: 'New project',
  repository: 'Repository',
  ...Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items).map((i) => [i.href.slice(1), i.label])),
};

export function segmentLabel(segment: string): string {
  return LABELS[segment] ?? segment;
}

export function isActive(pathname: string, href: string): boolean {
  if (href === '/settings/profile') return pathname.startsWith('/settings');
  return pathname === href || pathname.startsWith(`${href}/`);
}
