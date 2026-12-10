# Code Debt Radar — Design System

> Status: **Draft for approval (Phase 02)** · Last updated: 2026-12-07
> Related: [COLOR_TOKENS](./COLOR_TOKENS.md) · [COMPONENT_GUIDELINES](./COMPONENT_GUIDELINES.md) · [RESPONSIVE_GUIDELINES](./RESPONSIVE_GUIDELINES.md)
> Live reference: `/design-system` in the web app (dev builds; production only with `ENABLE_DESIGN_SYSTEM_PREVIEW=true`).

## 1. Design principles

1. **Precision over decoration.** Structure comes from alignment, spacing and 1px borders, not shadows, gradients or glass. Shadows are reserved for layers that float (menus, dialogs).
2. **Dense, not cramped.** Developers scan tables of findings. The default text is 14px, table cells 13px, rows 40px, and the spacing scale keeps rhythm consistent at that density.
3. **Truthful data presentation.** Every number is real or clearly labeled as an example. Empty states explain; they never invent. Estimates (remediation effort) are labeled as estimates.
4. **Meaning is never color alone.** Severity has bar counts, ratings have letters, statuses have icons and text, trends have arrows.
5. **Calm motion.** 120–260ms transitions that explain where something came from. Nothing loops except loading indicators. `prefers-reduced-motion` turns animation off.
6. **Keyboard-first.** Everything is reachable and operable without a pointer; focus is always visible.

## 2. Architecture

```
apps/web/src/
├── styles/tokens.css            # ALL tokens (Tailwind @theme + layout vars + light overrides)
├── app/globals.css              # Tailwind import, base styles, shared utilities, reduced motion
├── components/ui/               # Generic primitives (shadcn/ui pattern, Radix-based, customized)
├── components/analysis/         # Code Debt Radar–specific components (score, severity, paths…)
├── components/layout/           # App chrome pieces (theme toggle; app shell in a later phase)
├── components/providers/        # ThemeProvider (next-themes + Motion config)
├── lib/utils.ts                 # cn() with our type scale registered in tailwind-merge
├── lib/format.ts                # Number, percent, effort and delta formatting
└── app/design-system/           # Living showcase of every token and component
```

- **Tailwind CSS v4**, CSS-first configuration. Tokens are declared in `@theme` and become utilities directly (`bg-surface`, `text-title`, `rounded-lg`). Tailwind's default colors, type sizes, radii, shadows and fonts are cleared so only the system's values exist.
- **shadcn/ui conventions**: components are owned source files built on Radix primitives (`radix-ui` package), styled with `class-variance-authority` variants, merged with `cn()`, and marked with `data-slot` attributes. `components.json` is kept so the shadcn CLI can scaffold new primitives, which are then restyled to the tokens.
- **Domain vocabulary** (`Severity`, `IssueStatus`, `RunStatus`, `DebtRating`, `IssueCategory`) comes from `packages/shared` (`@cdr/shared/domain`), mirroring the database enums. `components/analysis/meta.ts` is the one place that maps these values to labels, icons and token classes.

## 3. Typography

**Font pairing:** Geist (interface) and Geist Mono (code, paths, metrics, identifiers). Served locally through the `geist` package (no runtime requests to font CDNs). Both are designed for UI on screens, share metrics so mixed sans/mono lines align, and Geist Mono has clear `0/O` and `1/l/I` distinctions for identifiers and hashes.

| Token | Size / line height | Weight | Tracking | Use |
|---|---|---|---|---|
| `text-display-lg` | 56 / 60 | 600 | −3.5% | Marketing hero only |
| `text-display` | 40 / 48 | 600 | −3% | Marketing sections, showcase title |
| `text-title` | 24 / 32 | 600 | −2% | Page heading (one per page), metric values |
| `text-heading` | 18 / 26 | 600 | −1.2% | Section heading |
| `text-subheading` | 15 / 22 | 600 | −0.6% | Card, panel and dialog titles |
| `text-body-lg` | 16 / 26 | 400 | — | Long-form text, docs, marketing body |
| `text-body` | 14 / 20 | 400 | — | **Default** UI text |
| `text-label` | 13 / 18 | 500 | — | Form labels, buttons, table cells, menu items |
| `text-caption` | 12 / 16 | 400 | — | Metadata, helper text, timestamps, table headers |
| `text-micro` | 11 / 14 | 500 | +1% | Badges (small), keyboard hints, group labels |
| `text-code` | 13 / 20 | (mono) | — | Code blocks |

Conventions:
- Use `font-mono` for file paths, rule IDs, commit SHAs, fingerprints, branch names in code-like contexts, and numbers in tables. Add the `numeric` utility (tabular figures) to any number that updates or is compared vertically.
- Secondary text uses color (`text-fg-muted`, `text-fg-subtle`), not smaller sizes.
- Each step bundles size, line height, weight and tracking; override weight with `font-*` only for deliberate emphasis.
- Sentence case everywhere ("Run analysis", not "Run Analysis"). No all-caps labels except keys inside `Kbd`.

## 4. Spacing and layout

**Base unit: 4px** (Tailwind `--spacing: 0.25rem`). Allowed steps in practice: `0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24`.

| Context | Value |
|---|---|
| Inline gap (icon ↔ label) | 6px (`gap-1.5`) |
| Between related controls | 8px (`gap-2`) |
| Form field stack | 16px (`gap-4`) |
| Card padding | 16px (`p-4`); dense cards `p-3` |
| Dialog padding | 20px (`px-5`) |
| Between cards in a grid | 16px (`gap-4`) |
| Between page sections | 40px (`py-10`) |
| Page gutter | 16px mobile → 32px ≥ 1024px (`px-(--layout-gutter)`) |

### Layout tokens (`:root`, used as `w-(--layout-sidebar)`)

| Token | Value | Use |
|---|---|---|
| `--layout-sidebar` | 240px | App sidebar (expanded) |
| `--layout-sidebar-collapsed` | 56px | Icon-only sidebar |
| `--layout-header` | 48px | App top bar |
| `--layout-header-marketing` | 64px | Marketing nav |
| `--layout-gutter` | 16px / 32px ≥ lg | Page side padding |

### Container widths (`max-w-*`)

| Token | Width | Use |
|---|---|---|
| `max-w-prose` | 720px | Readable text blocks, settings forms |
| `max-w-content` | 1280px | App page content |
| `max-w-wide` | 1440px | Marketing, wide dashboards |
| `max-w-dialog-sm` | 400px | Confirmations |
| `max-w-dialog-md` | 512px | Single-section forms (default dialog) |
| `max-w-dialog-lg` | 672px | Multi-section forms, command menu |
| `max-w-dialog-xl` | 896px | Previews, diffs |

### Control and row heights

| Token | Desktop | Touch (`pointer: coarse`) | Use |
|---|---|---|---|
| `--control-xs` | 24px | 32px | Inline actions, copy buttons |
| `--control-sm` | 28px | 36px | Toolbars, dense forms, menu items |
| `--control-md` | 32px | 40px | **Default** buttons and inputs |
| `--control-lg` | 40px | 44px | Primary CTAs, marketing |
| `--row-compact` | 32px | 40px | Dense tables |
| `--row-default` | 40px | 44px | Default tables |
| `--row-comfortable` | 48px | 48px | Tables with two-line cells |

Touch devices get larger hit targets automatically from the same components — no separate mobile variants.

### Grid
- App pages: CSS grid with 16px gaps; metric rows `grid-cols-1 sm:grid-cols-2 xl:grid-cols-4`; two-panel rows `lg:grid-cols-2`.
- App shell (later phase): `[sidebar 240px] [content minmax(0,1fr)]`, sidebar collapses to 56px at `lg` and becomes an overlay drawer below `md`.
- Prefer container queries (`@container`, `@lg:`) inside reusable components whose width depends on where they are placed (e.g. `LanguageDistribution` legend).

## 5. Shape and elevation

| Radius | Value | Use |
|---|---|---|
| `rounded-xs` | 3px | Badges, kbd, line references |
| `rounded-sm` | 4px | Checkboxes, small chips |
| `rounded-md` | 6px | Buttons, inputs, menu items |
| `rounded-lg` | 8px | Cards, panels, popovers, tables |
| `rounded-xl` | 12px | Dialogs, drawers, bottom sheets |
| `rounded-full` | — | Avatars, switches, progress bars, status dots |

Elevation: page (`bg`) → content (`surface` + `border`) → floating (`surface-elevated` + `shadow-overlay`) → modal (`surface-elevated` + `shadow-dialog` over a 70% `bg` scrim). Cards never get drop shadows.

## 6. Iconography

- **Lucide only** (`lucide-react`). No emoji, no mixed icon sets, no decorative icons.
- Sizes: **16px** (`size-4`) default in buttons, inputs, menus and tables; **14px** (`size-3.5`) in badges, status labels and dense rows; **12px** (`size-3`) inside small badges and sort indicators; **20px** (`size-5`) in empty states and large buttons.
- Icons inherit `currentColor`. Use muted text tokens for neutral icons (`text-fg-subtle`) and status `-text` tokens for state icons.
- Decorative icons get `aria-hidden`. Icon-only buttons must use `IconButton`, which requires a `label` (accessible name + tooltip).
- One icon per meaning across the product: `FolderGit2` = project/repository, `GitBranch` = branch, `CircleDot` = open issue, `CircleCheck` = resolved/completed, `RotateCcw` = reopened, `Clock` = queued, `Hourglass` = timed out, `TriangleExclamationPoint` = error/warning, `LinkOff` = access revoked.
- Severity uses a custom 4-bar glyph (`SeverityIcon`), not a Lucide icon, so it reads as a scale.

## 7. Motion

| Token | Value | Use |
|---|---|---|
| `--duration-fast` | 120ms | Hover, press, color changes |
| `--duration-base` | 180ms | Menus, tabs, toggles |
| `--duration-slow` | 260ms | Drawers, progress fills, layout changes |
| `--ease-standard` | `cubic-bezier(0.2,0,0,1)` | Most transitions |
| `--ease-out` | `cubic-bezier(0.16,1,0.3,1)` | Entering elements |
| `--ease-in` | `cubic-bezier(0.4,0,1,1)` | Exiting elements (shorter) |

Keyframe animations (`animate-pop-in`, `animate-sheet-in-right`, `animate-overlay-in`, …) are defined in `tokens.css` and bound to Radix `data-state` attributes. Exits are faster than entrances.

**Framer Motion** (installed as `motion`, the library's current package name; imported from `motion/react`) is reserved for layout animations that CSS cannot express (list reordering, shared-element transitions in later phases). `MotionConfig reducedMotion="user"` is set globally.

**Reduced motion:** with `prefers-reduced-motion: reduce`, all CSS animations and transitions collapse to 1ms. Loading indicators stay understandable through text ("Analyzing", "1,204 of 3,880 files").

## 8. Interaction states

Every interactive component implements the same state model (details per component in [COMPONENT_GUIDELINES](./COMPONENT_GUIDELINES.md)):

| State | Treatment |
|---|---|
| Hover | Background steps one surface level (`surface-hover`) or border strengthens (`border-strong`); text may move `fg-muted` → `fg`. Only on devices with hover. |
| Focus (keyboard) | 2px `ring` outline with 2px offset (`focus-ring`) or inset (`focus-ring-inset`) in tight containers. Inputs: accent border + 3px 25% accent ring. Never removed without replacement. |
| Active / pressed | `surface-active`, or the hover color of solid buttons, shadow removed. |
| Selected | `surface-active` rows; `accent` underline for tabs; `accent-subtle` for nav items. |
| Disabled | 50% opacity, `cursor-not-allowed`/no pointer events, removed from tab order (native `disabled`). Explain why nearby when not obvious. |
| Loading | Buttons keep their width and show a spinner (`aria-busy`); regions use skeletons with `aria-busy="true"`. |
| Invalid | `aria-invalid` drives a `danger` border/ring; error text below the field, linked by `aria-describedby`, announced with `role="alert"`. |

## 9. Accessibility baseline

- WCAG 2.2 AA. Text contrast ≥ 4.5:1 (verified by `npm run check:tokens`), UI graphics ≥ 3:1 or paired with text.
- All Radix-based overlays trap focus, close on `Esc`, restore focus to the trigger, and are labeled by their titles.
- Tables use `<th scope>`, `aria-sort` on sortable headers, and a labeled scroll region when they overflow.
- Live regions: copy confirmations, pagination ranges and analysis progress use `aria-live="polite"`.
- Hit areas: checkboxes and switches extend their hit area with an invisible pseudo-element; touch devices get 40px+ controls.
- `lang`, page titles, and landmark roles (`nav`, `main`, `header`) are set at the layout level.

## 10. Content guidelines

- Sentence case, plain verbs: "Run analysis", "Delete project", "Mark as false positive".
- Buttons say what happens; destructive confirmations repeat the object ("Delete “api-gateway”?").
- Numbers: thousands separators, compact form (`12.5K`) only with the exact value in a tooltip; effort as `3h 20m` / `2d 4h` (8-hour days); a true minus sign (−) in deltas.
- Never show raw error messages or stack traces; show what happened, what to do, and an error ID.
