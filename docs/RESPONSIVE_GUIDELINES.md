# Code Debt Radar — Responsive Guidelines

> Status: **Draft for approval (Phase 02)** · Last updated: 2026-12-07
> Related: [DESIGN_SYSTEM §4](./DESIGN_SYSTEM.md#4-spacing-and-layout) · [COMPONENT_GUIDELINES](./COMPONENT_GUIDELINES.md)

## 1. Strategy

**Desktop-first in priority, mobile-first in CSS.** Developers do deep work (triaging issues, reading code, comparing runs) on laptops and large monitors, so layouts are designed for ≥ 1280px first. Styles are still written mobile-first (unprefixed = smallest screen, `md:`/`lg:` add complexity) so that phones always get a working, uncluttered layout.

What phones must do well: check a project's score and trend, see whether an analysis passed, read an issue and its location, triage (acknowledge / won't fix), and accept invitations. Heavy exploration (multi-column tables, side-by-side diffs) degrades gracefully to scrolling and stacked layouts rather than being removed.

## 2. Breakpoints

Tailwind defaults, used consistently:

| Name | Min width | Target devices | Layout behavior |
|---|---|---|---|
| (base) | 0 | Phones (360–430px) | Single column; sheets instead of dialogs/drawers; 16px gutter |
| `sm` | 640px | Large phones landscape, small tablets | Dialogs become centered; 2-column metric grids; drawer becomes side panel |
| `md` | 768px | Tablets portrait | Full breadcrumbs; 2-column content grids |
| `lg` | 1024px | Tablets landscape, small laptops | Persistent sidebar (collapsed 56px); 32px gutter; secondary nav columns |
| `xl` | 1280px | Laptops | Expanded sidebar (240px); 4-column metric rows |
| `2xl` | 1536px | Large monitors | Content capped at `max-w-content` (1280px) or `max-w-wide` (1440px); extra space becomes margin |

Use **container queries** (`@container` + `@sm:`/`@lg:`) for reusable components whose width depends on placement (legends, cards in grids), and viewport breakpoints for page layout.

## 3. Layout patterns

| Pattern | Phone | Tablet | Desktop |
|---|---|---|---|
| App shell (later phase) | Top bar + menu button; sidebar as left drawer | Collapsed icon sidebar (56px) | Expanded sidebar (240px), collapsible |
| Page header | Title + one primary action; secondary actions in a "More" menu | Title + actions inline | Title, breadcrumbs, actions inline |
| Metric row | 1 column | 2 columns | 4 columns |
| Two-panel content | Stacked | Stacked or 2 columns (`md`) | 2 columns (`lg`) |
| Data tables | Horizontal scroll inside container; key columns first | Same, more columns visible | All columns |
| Issue detail | Full-screen bottom sheet | Right drawer | Right drawer (`max-w-dialog-md`/`lg`) or split view |
| Dialogs | Bottom sheet (full width, rounded top, safe-area padding) | Centered | Centered, sized `sm`–`xl` |
| Breadcrumbs | First + current item (middle collapsed to "…") | Full | Full |
| Tabs | Horizontally scrollable, no wrapping | Full | Full |
| Command menu | Inset 12px from edges | Centered `max-w-dialog-lg` | Same |

## 4. Touch and input

- Under `pointer: coarse`, control tokens grow automatically: default controls 32 → 40px, small 28 → 36px, table rows 40 → 44px. Components need no mobile-specific variants.
- Checkboxes and switches have an invisible 8px hit-area extension.
- Hover-only affordances are forbidden: anything revealed on hover (row actions, copy buttons) must also be visible or reachable on focus and on touch (a "More" menu or always-visible icon on touch).
- Keyboard shortcuts are hints, never the only path; `Kbd` hints hide where they make no sense (e.g. `/` search hint on touch is acceptable to show but must not be required).

## 5. Content adaptation rules

- **Truncate the right thing:** file paths truncate the directory, never the file name (`FilePath`); titles truncate with an ellipsis and expose the full text via `title`/tooltip; numbers never truncate.
- **Compact numbers** (`12.5K`) on narrow layouts, with the exact value available in a tooltip/`title`.
- **Hide labels, not meaning:** icon-only buttons on phones keep their `aria-label`; pagination hides "Previous/Next" text but keeps the arrows and the range text.
- **Analysis progress** shows only the active step's label on phones; completed steps keep their check marks.
- Never use `display: none` to remove data a user needs to act on; move it into a sheet or a disclosure instead.

## 6. Safe areas and viewport units

- Use `dvh` (`min-h-dvh`, `max-h-[92dvh]`) instead of `vh` for full-height layouts so mobile browser chrome doesn't hide content.
- Bottom sheets and sticky footers pad with `env(safe-area-inset-bottom)`.
- Sticky headers use the `--layout-header` token so anchor offsets (`scroll-mt-*`) stay aligned.

## 7. Testing checklist (per component / page)

Check in **both themes** at:

| Width | Represents |
|---|---|
| 375 × 812 | Phone (iPhone mini/SE class), with touch emulation |
| 768 × 1024 | Tablet portrait |
| 1024 × 768 | Small laptop / tablet landscape |
| 1440 × 900 | Laptop / desktop |

Verify:
1. No horizontal page scroll (`document.documentElement.scrollWidth === innerWidth`); only tables and code blocks scroll inside their containers.
2. All actions remain reachable; dialogs and drawers fit and scroll internally.
3. Focus order follows visual order after reflow.
4. Text doesn't overlap or clip; truncated text has a way to see the full value.
5. Touch targets ≥ 40px on touch emulation.
6. 200% browser zoom at 1280px behaves like the 640px layout without loss of content.

Phase 02 validation (2026-12-07): the `/design-system` page was checked at 375px (touch emulation), 768px and desktop width, in dark and light themes; no horizontal page overflow was found and dialogs render as bottom sheets on the phone layout.
