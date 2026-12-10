# Code Debt Radar — Component Guidelines

> Status: **Draft for approval (Phase 02)** · Last updated: 2026-12-07
> Related: [DESIGN_SYSTEM](./DESIGN_SYSTEM.md) · [COLOR_TOKENS](./COLOR_TOKENS.md) · Live examples: `/design-system`

## 1. Conventions for every component

- **Location:** generic primitives in `apps/web/src/components/ui/`, product-specific components in `components/analysis/`. One component family per file, kebab-case file names, PascalCase exports.
- **API shape:** extend the native element's props (`ComponentProps<'button'>`) or the Radix primitive's props; add variants with `cva`; accept `className` last and merge with `cn()`. Optional props are typed `?: T | undefined` (we compile with `exactOptionalPropertyTypes`).
- **Styling:** tokens only (see COLOR_TOKENS). Sizes come from the control/row/layout tokens (`h-(--control-md)`), not ad-hoc pixel values.
- **`data-slot`** attribute on root elements for targeted styling from parents.
- **Server vs client:** components are server-compatible unless they need state, effects or Radix interactivity (`'use client'` at the top). Pure display components (`Badge`, `Card`, `Table`, `SeverityBadge`, `DebtScore`, …) stay server components.
- **Accessibility is part of the API:** components that can't be accessible without a label *require* it in their types (`IconButton.label`, `Progress.label`, `Sparkline.label`).
- **No fake data inside components.** Components receive data via props; examples live only in the showcase.

## 2. Core components (`components/ui`)

| Component | File | Notes |
|---|---|---|
| Button | `button.tsx` | Variants `primary`, `secondary` (default), `ghost`, `danger`, `link`; sizes `xs`–`lg` + `icon-*`; `loading`, `asChild` |
| IconButton | `icon-button.tsx` | Required `label` → `aria-label` + tooltip; optional `shortcut` |
| Input, Textarea | `input.tsx` | `leading` / `trailing` slots; shared `fieldBase` styling |
| Field, Label | `field.tsx` | Wires label, description and error to the control via render prop |
| Select | `select.tsx` | Radix Select; trigger sizes `sm` / `md` |
| Checkbox | `checkbox.tsx` | Checked / unchecked / `indeterminate` |
| Switch | `switch.tsx` | Immediate settings only |
| Tabs | `tabs.tsx` | `underline` (views) and `segmented` (representations) |
| Badge | `badge.tsx` | Tones `neutral`, `accent`, `success`, `warning`, `danger`, `outline`; `dot` |
| Tooltip | `tooltip.tsx` | `Tooltip` convenience wrapper with shortcut keys; `TooltipProvider` in root layout |
| DropdownMenu | `dropdown-menu.tsx` | Items, checkbox/radio items, labels, separators, shortcuts, submenus, `tone="danger"` |
| Dialog | `dialog.tsx` | Sizes `sm`–`xl`; header/body/footer; bottom sheet on phones |
| Drawer | `drawer.tsx` | Right side panel (bottom sheet on phones) or `bottom` |
| Card | `card.tsx` | Header/title/description/action/content/footer; `interactive` |
| Table | `table.tsx` | Density `compact`/`default`/`comfortable`; sortable `TableHead`; scroll region |
| Pagination | `pagination.tsx` | Cursor-based range display ("1–50 of 1,240") with previous/next |
| Breadcrumb | `breadcrumb.tsx` | Collapses middle items below `md` |
| Avatar, AvatarGroup | `avatar.tsx` | Circle for people, square for orgs/repos; initials fallback |
| Progress | `progress.tsx` | Determinate or indeterminate; required `label` |
| Spinner | `spinner.tsx` | Short inline waits only |
| Skeleton, SkeletonText | `skeleton.tsx` | Decorative; parent region carries `aria-busy` |
| EmptyState, ErrorState | `state.tsx` | `page` / `inline` sizes; ErrorState shows a copyable error ID |
| Toaster, toast | `toast.tsx` | Sonner, styled with tokens; theme-aware |
| SearchInput, CommandMenu | `search.tsx` | `/` hotkey, `Esc` to clear; ⌘K palette built on cmdk |
| Kbd, Separator, CopyButton | `kbd.tsx`, `separator.tsx`, `copy-button.tsx` | Supporting pieces |

### Buttons
- **One `primary` per view** (the action the page exists for). Everything else is `secondary` or `ghost`.
- `danger` only for destructive actions, and only after a confirmation dialog that names the object.
- Labels are verbs + objects ("Run analysis"). Leading icons are optional and must reinforce the label.
- `loading` keeps the button's width, shows a spinner, sets `aria-busy` and prevents double submission; it is not dimmed like `disabled`.
- Use `asChild` with `next/link` for navigation that looks like a button; never use a `<button>` to navigate.

### Icon buttons
- Only for universally understood actions (close, more, copy, refresh, settings). Otherwise use a labeled button.
- The tooltip mirrors the `label` and can show a keyboard shortcut. Set `showTooltip={false}` only when a visible label is adjacent (e.g. dialog close).

### Form controls
- Always use `Field` so the label, description and error are programmatically associated.
- Validate on submit and on blur; don't show errors while the user is still typing into an untouched field.
- Error text says how to fix: "Path must be relative to the repository root (no leading “/”)", not "Invalid value".
- Required fields are marked with `*` and `aria-required`; optional fields are the exception worth labeling "(optional)" in long forms.
- `Checkbox` inside forms that are submitted; `Switch` for settings that apply immediately.
- `Select` for 4–15 options; fewer → radio/segmented control; more → a searchable combobox (to be added when needed).
- Use `font-mono` on inputs that take code-like values (paths, globs, branch names).

### Tabs
- `underline` switches between views of a page (Overview / Issues / Files) and can be synced with the URL.
- `segmented` switches representations or density of the same data (Chart / Table, Compact / Default).
- Counts in tab labels use `<Badge size="sm">`.

### Badges vs status components
- `Badge` is for attributes and counts (language, branch, "Beta", 128).
- Use the dedicated components for states with domain meaning: `SeverityBadge`, `IssueStatusBadge`, `RunStatusBadge`, `RepositoryStatus`. Don't recreate them with generic badges.

### Menus, dialogs and drawers
- `DropdownMenu` for actions on an object; destructive items go last, after a separator, with `tone="danger"`.
- `Dialog` for decisions that block progress (create, confirm, destructive). Destructive confirmations use `size="sm"`, `role="alertdialog"`, `hideClose`, and put Cancel before the destructive action.
- `Drawer` for inspecting details or filtering while keeping page context (issue detail, filters, run log).
- Never stack a dialog on a dialog. A drawer may open a confirmation dialog.

### Cards
- Use a card to group a self-contained unit (a metric, a chart, a project). Don't nest cards; don't use a card around a whole page section that already has a heading.
- An `interactive` card is one link: put the link in the title with an `after:absolute after:inset-0` overlay and set `className="relative"` on the card, so the whole card is clickable but only one focus stop exists.

### Tables
- Default density in app tables; `compact` for long lists users scan (issues, files); `comfortable` when cells have two lines.
- Right-align numbers (`align="right"` adds tabular figures). Paths and IDs in `font-mono`.
- Sortable headers use `sort` + `onSort` (sets `aria-sort`). Only one column is sorted at a time.
- Empty results render a single row containing an inline `EmptyState` that explains the filter.
- On narrow screens tables scroll horizontally inside their container; pass `label` so the scroll region is named.

### Loading, empty and error
- **Skeletons** for initial page/region loads, shaped like the final content. **Spinners** for inline waits < 2s. **Progress** when progress is measurable.
- **Empty states** describe what will appear and give the next action. They never show sample data that could be mistaken for real results.
- **Error states** use plain language, a recovery action (Retry), and the request ID (`errorId`) for support. Not-found and forbidden are presented the same way (tenant isolation, see SECURITY_PLAN).

### Toasts
- Confirm actions the user just took ("Analysis queued", "Issue marked as won’t fix" with Undo).
- Not for errors that need attention (use inline errors or an ErrorState) and not for system events (use notifications).
- Keep to one line of title + optional one line of description.

### Search
- `SearchInput` filters the current list in place; enable `hotkey` (`/`) on the page's primary list only.
- `CommandMenu` (⌘K / Ctrl+K) is global navigation and actions; it will be opened by the app shell.

## 3. Analysis components (`components/analysis`)

| Component | Purpose | Key props |
|---|---|---|
| `DebtScore` | Health score ring (0–100) colored by rating | `score`, `rating`, `size` |
| `RatingBadge` | A–E rating tile | `rating`, `size` |
| `SeverityIcon`, `SeverityBadge` | 4-bar severity glyph with label | `severity`, `display: 'full' \| 'icon'` |
| `ComplexityBadge` | Metric value vs threshold with band dot | `value`, `threshold`, `kind` |
| `FilePath` | Mono path; directory truncates first; optional copy | `path`, `startLine`, `endLine`, `copyable` |
| `LineReference` | `L42` / `L42–58` | `start`, `end` |
| `CodeSnippet` | Read-only excerpt with gutter and highlight range | `code`, `startLine`, `highlight`, `path` |
| `IssueStatusBadge` | Issue lifecycle status | `status` |
| `RunStatusBadge` | Analysis run status | `status` |
| `RepositoryStatus` | Integration health of a repository | `state`, `showDescription` |
| `AnalysisProgress` | Run pipeline steps + file progress | `status`, `stoppedAt`, `files`, `detail` |
| `TrendIndicator` | Signed delta colored by polarity | `delta`, `polarity`, `formatted` |
| `Sparkline` | Inline micro-trend (supplementary) | `values`, `label` |
| `MetricCard` | Headline metric tile | `label`, `value`, `unit`, `trend`, `chart`, `footnote`, `loading` |
| `LanguageDistribution` | LOC by language: stacked bar + legend | `data` |
| `DebtBreakdown` | Effort by category: bars + exact values, rows link to filtered issues | `data` |

Usage rules:
- **Score and rating together.** Show `DebtScore` on project overviews; use `RatingBadge` in lists and tables. Always make the score explainable (link to the breakdown).
- **Severity everywhere is `SeverityBadge`.** Use `display="icon"` only in dense tables where the column header says "Severity".
- **Trend polarity must be explicit.** Debt, issues, complexity and duplication are `lower-is-better`; health score is `higher-is-better`. Never color a delta without polarity.
- **Paths and snippets:** `CodeSnippet` renders only when the organization allows snippet storage (SECURITY_PLAN §7); otherwise show `FilePath` with a link to the provider. Snippets are rendered as text, never HTML.
- **Charts print values.** `LanguageDistribution` and `DebtBreakdown` always show exact numbers in text; the bars are a visual aid. Full time-series charts (Recharts) arrive with dashboards and must include a hover layer and a table view.
- **Analysis progress** reflects the real run state from the API; never animate fake progress.

## 4. Adding a component

1. Check whether an existing component plus a variant solves it. Prefer extending a variant over a new component.
2. For a new primitive, scaffold with the shadcn CLI or Radix directly, then restyle with tokens and our conventions (no stock shadcn colors such as `bg-primary`/`text-muted-foreground`).
3. Implement all interaction states (DESIGN_SYSTEM §8), keyboard behavior and accessible names.
4. Add it to `/design-system` with realistic but clearly illustrative content.
5. Run `npm --workspace @cdr/web run typecheck`, `npm --workspace @cdr/web run lint` and `npm run check:tokens` and check it at 375px, 768px and ≥ 1280px in both themes.
6. Document it in this file.
