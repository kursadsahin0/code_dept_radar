'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useSyncExternalStore, type ReactNode } from 'react';

import { IconButton } from '@/components/ui/icon-button';
import { useI18n } from '@/lib/i18n/client';

const ORDER = ['dark', 'light', 'system'] as const;
type ThemeChoice = (typeof ORDER)[number];

const META: Record<ThemeChoice, { label: string; icon: ReactNode }> = {
  dark: { label: 'Theme: dark', icon: <Moon /> },
  light: { label: 'Theme: light', icon: <Sun /> },
  system: { label: 'Theme: system', icon: <Monitor /> },
};

const noop = () => () => {};

/** Cycles dark → light → system. Renders a stable placeholder until mounted to avoid hydration mismatch. */
export function ThemeToggle() {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const current: ThemeChoice = mounted && (ORDER as readonly string[]).includes(theme ?? '') ? (theme as ThemeChoice) : 'dark';
  const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length] ?? 'dark';

  return (
    <IconButton
      label={t('{current} (switch to {next})', { current: t(META[current].label), next: t(next) })}
      icon={META[current].icon}
      size="sm"
      onClick={() => setTheme(next)}
    />
  );
}
