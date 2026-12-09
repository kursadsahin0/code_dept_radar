import { FileCode, FolderGit2, GitBranch, Search, Settings } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Section, Specimen } from './section';

/** Class names are listed literally so Tailwind can detect them. */
const COLOR_GROUPS: { title: string; swatches: { name: string; className: string; ink?: boolean }[] }[] = [
  {
    title: 'Surfaces',
    swatches: [
      { name: 'bg', className: 'bg-bg' },
      { name: 'surface', className: 'bg-surface' },
      { name: 'surface-elevated', className: 'bg-surface-elevated' },
      { name: 'surface-hover', className: 'bg-surface-hover' },
      { name: 'surface-active', className: 'bg-surface-active' },
      { name: 'surface-sunken', className: 'bg-surface-sunken' },
    ],
  },
  {
    title: 'Borders',
    swatches: [
      { name: 'border-subtle', className: 'bg-border-subtle' },
      { name: 'border', className: 'bg-border' },
      { name: 'border-strong', className: 'bg-border-strong' },
    ],
  },
  {
    title: 'Text',
    swatches: [
      { name: 'fg', className: 'bg-fg', ink: true },
      { name: 'fg-muted', className: 'bg-fg-muted', ink: true },
      { name: 'fg-subtle', className: 'bg-fg-subtle', ink: true },
      { name: 'fg-disabled', className: 'bg-fg-disabled', ink: true },
    ],
  },
  {
    title: 'Accent',
    swatches: [
      { name: 'accent', className: 'bg-accent' },
      { name: 'accent-solid', className: 'bg-accent-solid' },
      { name: 'accent-subtle', className: 'bg-accent-subtle' },
      { name: 'accent-text', className: 'bg-accent-text', ink: true },
    ],
  },
  {
    title: 'Status',
    swatches: [
      { name: 'success', className: 'bg-success' },
      { name: 'success-subtle', className: 'bg-success-subtle' },
      { name: 'warning', className: 'bg-warning' },
      { name: 'warning-subtle', className: 'bg-warning-subtle' },
      { name: 'danger', className: 'bg-danger' },
      { name: 'danger-subtle', className: 'bg-danger-subtle' },
    ],
  },
  {
    title: 'Severity',
    swatches: [
      { name: 'severity-critical', className: 'bg-severity-critical' },
      { name: 'severity-high', className: 'bg-severity-high' },
      { name: 'severity-medium', className: 'bg-severity-medium' },
      { name: 'severity-low', className: 'bg-severity-low' },
      { name: 'severity-info', className: 'bg-severity-info' },
    ],
  },
  {
    title: 'Rating',
    swatches: [
      { name: 'rating-a', className: 'bg-rating-a' },
      { name: 'rating-b', className: 'bg-rating-b' },
      { name: 'rating-c', className: 'bg-rating-c' },
      { name: 'rating-d', className: 'bg-rating-d' },
      { name: 'rating-e', className: 'bg-rating-e' },
    ],
  },
  {
    title: 'Chart (categorical, fixed order)',
    swatches: [
      { name: 'chart-1', className: 'bg-chart-1' },
      { name: 'chart-2', className: 'bg-chart-2' },
      { name: 'chart-3', className: 'bg-chart-3' },
      { name: 'chart-4', className: 'bg-chart-4' },
      { name: 'chart-5', className: 'bg-chart-5' },
      { name: 'chart-6', className: 'bg-chart-6' },
      { name: 'chart-7', className: 'bg-chart-7' },
      { name: 'chart-8', className: 'bg-chart-8' },
      { name: 'chart-other', className: 'bg-chart-other' },
    ],
  },
];

const TYPE_SCALE = [
  { token: 'text-display', spec: '40 / 48 · 600 · −3%', sample: 'Know where your debt lives' },
  { token: 'text-title', spec: '24 / 32 · 600 · −2%', sample: 'Project overview' },
  { token: 'text-heading', spec: '18 / 26 · 600 · −1.2%', sample: 'Debt by category' },
  { token: 'text-subheading', spec: '15 / 22 · 600', sample: 'Hotspots' },
  { token: 'text-body-lg', spec: '16 / 26 · 400', sample: 'Long-form reading text for documentation and marketing.' },
  { token: 'text-body', spec: '14 / 20 · 400', sample: 'Default interface text for descriptions and content.' },
  { token: 'text-label', spec: '13 / 18 · 500', sample: 'Form label · Table cell · Menu item' },
  { token: 'text-caption', spec: '12 / 16 · 400', sample: 'Analyzed 3 minutes ago · 1,204 files' },
  { token: 'text-micro', spec: '11 / 14 · 500', sample: 'BADGE · KEYBOARD HINT' },
] as const;

const SPACING = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24] as const;
const SPACING_CLASS: Record<(typeof SPACING)[number], string> = {
  1: 'w-1',
  2: 'w-2',
  3: 'w-3',
  4: 'w-4',
  5: 'w-5',
  6: 'w-6',
  8: 'w-8',
  10: 'w-10',
  12: 'w-12',
  16: 'w-16',
  20: 'w-20',
  24: 'w-24',
};

export function Foundations() {
  return (
    <>
      <Section
        id="colors"
        title="Color"
        description="Semantic tokens only. Components reference roles (surface, fg-muted, danger) — never raw values. Toggle the theme to compare dark and light."
      >
        {COLOR_GROUPS.map((group) => (
          <Specimen key={group.title} title={group.title} surface={false}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {group.swatches.map((s) => (
                <div key={s.name} className="flex flex-col gap-1.5">
                  <div className={cn('h-12 rounded-md border border-border', s.className)} />
                  <code className="truncate text-caption text-fg-muted">{s.name}</code>
                </div>
              ))}
            </div>
          </Specimen>
        ))}
      </Section>

      <Section
        id="typography"
        title="Typography"
        description="Geist for interface text, Geist Mono for code, paths, metrics and identifiers. Each step bundles size, line height, weight and tracking."
      >
        <Specimen title="Type scale">
          <div className="flex flex-col divide-y divide-border-subtle">
            {TYPE_SCALE.map((t) => (
              <div key={t.token} className="grid gap-1 py-3 first:pt-0 last:pb-0 md:grid-cols-[10rem_1fr] md:items-baseline md:gap-6">
                <div className="flex flex-col">
                  <code className="text-caption text-fg">{t.token}</code>
                  <span className="text-caption text-fg-subtle">{t.spec}</span>
                </div>
                <p className={cn(t.token, 'truncate')}>{t.sample}</p>
              </div>
            ))}
          </div>
        </Specimen>
        <Specimen title="Monospace">
          <div className="flex flex-col gap-2 font-mono">
            <p className="text-code">src/server/analysis/ingest.ts:142</p>
            <p className="text-code text-fg-muted">complexity/cognitive · v2 · fingerprint 9f3c…a21e</p>
            <p className="text-caption text-fg-subtle numeric">1,204 files · 84,310 LOC · 0123456789</p>
          </div>
        </Specimen>
        <Specimen title="Text colors">
          <div className="flex flex-col gap-1">
            <p className="text-fg">Primary — headings and content</p>
            <p className="text-fg-muted">Secondary — descriptions, supporting text</p>
            <p className="text-fg-subtle">Tertiary — metadata, placeholders, timestamps</p>
            <p className="text-fg-disabled">Disabled — unavailable controls only</p>
            <p className="text-accent-text">Accent — links and interactive text</p>
          </div>
        </Specimen>
      </Section>

      <Section
        id="spacing"
        title="Spacing, radius and elevation"
        description="4px base unit. Radii stay small; borders carry structure and shadows are reserved for floating layers."
      >
        <Specimen title="Spacing scale (Tailwind steps × 4px)">
          <div className="flex flex-col gap-2">
            {SPACING.map((s) => (
              <div key={s} className="flex items-center gap-4">
                <code className="w-8 text-caption text-fg-subtle">{s}</code>
                <div className={cn('h-2 rounded-xs bg-accent', SPACING_CLASS[s])} />
                <span className="text-caption text-fg-muted numeric">{s * 4}px</span>
              </div>
            ))}
          </div>
        </Specimen>
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Radius">
            <div className="flex flex-wrap items-end gap-4">
              {(
                [
                  ['xs · 3', 'rounded-xs'],
                  ['sm · 4', 'rounded-sm'],
                  ['md · 6', 'rounded-md'],
                  ['lg · 8', 'rounded-lg'],
                  ['xl · 12', 'rounded-xl'],
                ] as const
              ).map(([label, cls]) => (
                <div key={label} className="flex flex-col items-center gap-1.5">
                  <div className={cn('size-12 border border-border-strong bg-surface-elevated', cls)} />
                  <code className="text-caption text-fg-subtle">{label}</code>
                </div>
              ))}
            </div>
          </Specimen>
          <Specimen title="Elevation">
            <div className="flex flex-wrap gap-4">
              {(
                [
                  ['surface', 'bg-surface border border-border'],
                  ['overlay', 'bg-surface-elevated border border-border shadow-overlay'],
                  ['dialog', 'bg-surface-elevated border border-border shadow-dialog'],
                ] as const
              ).map(([label, cls]) => (
                <div key={label} className={cn('flex h-16 w-28 items-end rounded-lg p-2', cls)}>
                  <code className="text-caption text-fg-subtle">{label}</code>
                </div>
              ))}
            </div>
          </Specimen>
        </div>
      </Section>

      <Section
        id="icons"
        title="Iconography"
        description="Lucide only, 1.5–2px strokes inheriting text color. 16px in controls and tables, 14px in badges and dense rows, 20px in empty states. Icons label meaning; they are never decoration."
      >
        <Specimen title="Sizes">
          <div className="flex flex-wrap items-end gap-6 text-fg-muted">
            {(
              [
                ['12 · size-3', 'size-3'],
                ['14 · size-3.5', 'size-3.5'],
                ['16 · size-4', 'size-4'],
                ['20 · size-5', 'size-5'],
              ] as const
            ).map(([label, cls]) => (
              <div key={label} className="flex flex-col items-center gap-2">
                <div className="flex gap-2">
                  <FolderGit2 className={cls} aria-hidden />
                  <GitBranch className={cls} aria-hidden />
                  <FileCode className={cls} aria-hidden />
                  <Search className={cls} aria-hidden />
                  <Settings className={cls} aria-hidden />
                </div>
                <code className="text-caption text-fg-subtle">{label}</code>
              </div>
            ))}
          </div>
        </Specimen>
      </Section>
    </>
  );
}
