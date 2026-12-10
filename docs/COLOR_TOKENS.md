# Code Debt Radar — Color Tokens


> **Updated palette.** The values in `apps/web/src/styles/tokens.css` are the source of truth. They were re-based on a black/graphite palette with orange, violet, green and yellow accents (reference: Outcrowd, “HR Management Dashboard”, dribbble.com/shots/27815108). Hex values in the tables below predate that change; token names and roles are unchanged.

> Status: **Draft for approval (Phase 02)** · Last updated: 2026-12-07
> Source of truth: [`apps/web/src/styles/tokens.css`](../apps/web/src/styles/tokens.css) · Related: [DESIGN_SYSTEM](./DESIGN_SYSTEM.md)

## 1. Rules

1. **Components use semantic tokens only.** `bg-surface`, `text-fg-muted`, `border-border`, `bg-danger-subtle`. Never hex values, never `rgb()` literals for color, never Tailwind palette classes.
2. **Tokens are defined once per theme.** Dark values live in the `@theme` block; light overrides live in `:root[data-theme='light']`. No other file defines colors.
3. **Tailwind's default palette is removed** (`--color-*: initial`). `bg-blue-500` does not compile, which makes accidental raw colors impossible.
4. **Enforcement:**
   - ESLint `no-restricted-syntax` rejects hex literals in TS/TSX.
   - `npm run check:tokens` ([`scripts/check-tokens.mjs`](../apps/web/scripts/check-tokens.mjs)) verifies: no duplicate tokens, dark/light parity, WCAG contrast for every text/background pair, and no hex or palette classes anywhere in `src/` outside the token file.
5. **Adding a token** requires a dark value, a light value, a contrast pair in `check-tokens.mjs` if it is used for text, and a row in this document.

## 2. Theming model

- Dark is the default (`<html data-theme="dark">`). `next-themes` switches `data-theme` between `dark`, `light`, and the OS preference (`system`) and persists the choice per browser.
- `color-scheme` is set per theme so native controls and scrollbars match.
- Use the opacity modifier for translucent variants of a token (`bg-bg/70`, `ring-accent/25`) rather than creating new tokens.

## 3. Neutrals

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#090D16` | `#F6F8FB` | Page canvas |
| `surface` | `#101725` | `#FFFFFF` | Cards, sidebar, tables |
| `surface-elevated` | `#151F30` | `#FFFFFF` | Popovers, menus, dialogs, secondary buttons |
| `surface-hover` | `#182235` | `#F2F5F9` | Hovered rows and items |
| `surface-active` | `#1D2A40` | `#E9EEF6` | Pressed or selected rows |
| `surface-sunken` | `#0C121E` | `#F3F5F9` | Inputs, code blocks |
| `border-subtle` | `#18212F` | `#EBEFF5` | Dividers inside a surface |
| `border` | `#202C3D` | `#E0E6EF` | Default borders |
| `border-strong` | `#2D3B52` | `#C9D2DF` | Hovered borders, unchecked controls |
| `fg` | `#EDF2FA` | `#0B1220` | Primary text |
| `fg-muted` | `#8B9BB4` | `#4E5C72` | Secondary text |
| `fg-subtle` | `#7D8CA5` | `#637086` | Tertiary text, metadata, placeholders |
| `fg-disabled` | `#4B5970` | `#A3AEBF` | Disabled labels (exempt from contrast, per WCAG) |
| `fg-on-accent` | `#FFFFFF` | `#FFFFFF` | Text on `accent-solid` / `danger-solid` |
| `fg-on-status` | `#0A0F1A` | `#0A0F1A` | Text on solid rating/status fills |

## 4. Accent (brand primary)

| Token | Dark | Light | Use |
|---|---|---|---|
| `accent` | `#4F8CFF` | `#2F6FEB` | Brand blue: active indicators, chart marks, focus |
| `accent-hover` | `#6A9EFF` | `#2563D8` | Hover state of accent marks |
| `accent-solid` | `#2F6FE4` | `#2F6FEB` | Primary button fill |
| `accent-solid-hover` | `#2A63D4` | `#2563D8` | Primary button hover |
| `accent-subtle` | `#192743` | `#EAF1FE` | Selected nav item, info backgrounds |
| `accent-text` | `#7AA8FF` | `#1F5BD0` | Links and accent text |
| `ring` | `#4F8CFF` | `#2F6FEB` | Focus ring |
| `selection` | `#23406F` | `#CFE0FD` | Text selection |

**Why `accent-solid` differs from `accent`:** the specified primary `#4F8CFF` with white text is 3.22:1, which fails WCAG AA for button labels. Buttons use a deeper step of the same hue (white text 4.65:1 dark, 4.57:1 light) while `#4F8CFF` stays the brand color for everything that isn't a text background.

## 5. Status

| Token | Dark | Light | Use |
|---|---|---|---|
| `success` / `-subtle` / `-text` | `#22C98A` / `#13302F` / `#3FD89D` | `#16A571` / `#E5F6EE` / `#0B7A51` | Completed, resolved, improving |
| `warning` / `-subtle` / `-text` | `#F5B942` / `#302E29` / `#F5B942` | `#E0A21B` / `#FCF2DC` / `#865700` | Degraded, reopened, timed out |
| `danger` / `-subtle` / `-text` | `#F16C75` / `#302330` / `#F47D85` | `#D93D4A` / `#FCE9EB` / `#B42B38` | Failed, errors, worsening |
| `danger-solid` / `-hover` | `#C7343F` / `#B42C37` | `#D02F3D` / `#B92633` | Destructive button fill |

Pattern: the base token is for marks (dots, bars, icons), `-subtle` for tinted backgrounds, `-text` for text on any surface or on its `-subtle` background.

## 6. Domain scales

### Severity (`severity-*`)
| Level | Dark | Light |
|---|---|---|
| `critical` | `#F16C75` | `#D93D4A` |
| `high` | `#F28B54` | `#E06A2B` |
| `medium` | `#F5B942` | `#D99A12` |
| `low` | `#7AA8FF` | `#2F6FEB` |
| `info` | `#8B9BB4` | `#7A879B` |

Severity is never shown by color alone: the `SeverityIcon` fills 0–4 bars, and labels are shown in full mode or provided as the accessible name in icon mode.

### Debt rating (`rating-a` … `rating-e`)
| Rating | Dark | Light |
|---|---|---|
| A | `#22C98A` | `#14A06A` |
| B | `#8BCF5A` | `#6BAF2E` |
| C | `#F5B942` | `#D99A12` |
| D | `#F28B54` | `#E06A2B` |
| E | `#F16C75` | `#D93D4A` |

Rating tiles always show the letter in `fg-on-status` (large bold text, ≥ 3:1 on every fill).

### Categorical chart palette (`chart-1` … `chart-8`, `chart-other`, `chart-track`)
| Slot | Dark | Light |
|---|---|---|
| 1 | `#338CED` | `#257DE0` |
| 2 | `#E76624` | `#F47230` |
| 3 | `#00A888` | `#00B894` |
| 4 | `#D28E05` | `#F2A600` |
| 5 | `#E24D8B` | `#EE7FAC` |
| 6 | `#0AAC23` | `#008A17` |
| 7 | `#9887EF` | `#6A4CE2` |
| 8 | `#EB6263` | `#EC4647` |
| other | `#56657D` | `#9AA5B6` |
| track | `#1A2333` | `#E8EDF4` |

Validated with a colorblind-separation checker against both chart surfaces. Results: all adjacent pairs pass the CVD ΔE ≥ 8 target (worst 10.1 dark / 11.8 light), the normal-vision floor (worst 21.1 / 20.5), and the lightness band. In light mode, slots 2–5 are below 3:1 against white, so **every categorical chart must carry visible labels or a legend with values** (the `LanguageDistribution` legend does).

Rules: hues are assigned to **entities in a fixed order, never by rank** (TypeScript is always slot 1, wherever it appears). A ninth series folds into `other`. Magnitude charts (e.g. `DebtBreakdown`) use the single `accent` hue, not categorical colors. Status colors are not reused as series colors.

## 7. Contrast results (`npm run check:tokens`, 2026-12-07)

All checks pass in both themes. Minimum requirements: 4.5:1 for text, 3:1 for large/bold text and UI graphics.

| Pair | Dark | Light |
|---|---|---|
| `fg` on `bg` | 17.29 | 17.60 |
| `fg-muted` on `surface-elevated` | 5.86 | 6.78 |
| `fg-subtle` on `surface-hover` (worst case for tertiary text) | 4.67 | 4.58 |
| `fg-on-accent` on `accent-solid` | 4.65 | 4.57 |
| `fg-on-accent` on `danger-solid` | 5.26 | 5.05 |
| `accent-text` on `accent-subtle` | 6.28 | 5.34 |
| `success-text` on `success-subtle` | 7.72 | 4.79 |
| `warning-text` on `warning-subtle` | 7.69 | 5.59 |
| `danger-text` on `danger-subtle` | 5.76 | 5.38 |

The full list (≈ 50 pairs per theme) is printed by `npm run check:tokens`.

**Documented exceptions (light theme graphics only):** `severity-medium`, `rating-b` and `rating-c` are 2.4–2.7:1 against white as *marks*. They never appear without their text label or letter, which carries the meaning (WCAG 1.4.11 is satisfied by the label). Rating tiles themselves pass because the letter is drawn in dark ink on the fill.
