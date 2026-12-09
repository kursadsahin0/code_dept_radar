import { FlaskConical, Radar } from 'lucide-react';

import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { AnalysisSection } from './analysis-section';
import { ComponentsSection } from './components-section';
import { Foundations } from './foundations';

const NAV = [
  {
    group: 'Foundations',
    items: [
      ['colors', 'Color'],
      ['typography', 'Typography'],
      ['spacing', 'Spacing & elevation'],
      ['icons', 'Iconography'],
    ],
  },
  {
    group: 'Components',
    items: [
      ['buttons', 'Buttons'],
      ['forms', 'Form controls'],
      ['navigation', 'Navigation'],
      ['feedback', 'Badges & menus'],
      ['overlays', 'Dialogs & drawers'],
      ['data', 'Cards & tables'],
      ['people', 'Avatars'],
      ['loading', 'Loading & states'],
      ['toasts', 'Toasts & search'],
    ],
  },
  {
    group: 'Analysis',
    items: [
      ['score', 'Debt score'],
      ['indicators', 'Indicators'],
      ['code', 'Paths & code'],
      ['progress', 'Analysis progress'],
      ['metrics', 'Metrics & breakdowns'],
    ],
  },
] as const;

export function Showcase() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-(--layout-header) max-w-wide items-center gap-3 px-(--layout-gutter)">
          <Radar className="size-4.5 text-accent" aria-hidden />
          <span className="text-label">Code Debt Radar</span>
          <span className="text-fg-disabled" aria-hidden>
            /
          </span>
          <span className="text-label text-fg-muted">Design system</span>
          <div className="ml-auto flex items-center gap-2">
            <Badge tone="warning" size="sm" className="hidden sm:inline-flex">
              <FlaskConical aria-hidden /> Example data
            </Badge>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-wide gap-10 px-(--layout-gutter) py-10 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label="Design system sections" className="hidden lg:block">
          <div className="sticky top-[calc(var(--layout-header)+2.5rem)] flex flex-col gap-6">
            {NAV.map((section) => (
              <div key={section.group} className="flex flex-col gap-1">
                <p className="px-2 pb-1 text-micro text-fg-subtle">{section.group}</p>
                {section.items.map(([id, label]) => (
                  <a
                    key={id}
                    href={`#${id}`}
                    className="focus-ring rounded-md px-2 py-1 text-label font-normal text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg"
                  >
                    {label}
                  </a>
                ))}
              </div>
            ))}
          </div>
        </nav>

        <main className="min-w-0">
          <div className="mb-12 flex max-w-prose flex-col gap-3">
            <h1 className="text-display">Design system</h1>
            <p className="text-body-lg text-fg-muted">
              Tokens and components for Code Debt Radar. All numbers, paths and names on this page are illustrative examples,
              not analysis results.
            </p>
          </div>
          <Foundations />
          <ComponentsSection />
          <AnalysisSection />
        </main>
      </div>
    </div>
  );
}
