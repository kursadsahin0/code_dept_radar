#!/usr/bin/env node
/**
 * Design token checks (run: `npm run check:tokens`).
 *
 * 1. Every color token is defined exactly once per theme block (no duplicates).
 * 2. Every color token defined in dark is also defined in light, and vice versa.
 * 3. Text/background pairs meet WCAG contrast targets in both themes.
 * 4. No hex colors or default Tailwind palette classes are used outside the token file.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tokensPath = join(root, 'src/styles/tokens.css');
const css = readFileSync(tokensPath, 'utf8');

let failures = 0;
const fail = (msg) => {
  failures += 1;
  console.error(`  ✗ ${msg}`);
};
const pass = (msg) => console.log(`  ✓ ${msg}`);

/** Extract the body of the first block whose selector matches. */
function block(selectorRegex) {
  const m = selectorRegex.exec(css);
  if (!m) throw new Error(`Block not found: ${selectorRegex}`);
  let depth = 0;
  const start = css.indexOf('{', m.index);
  for (let i = start; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') depth -= 1;
    if (depth === 0) return css.slice(start + 1, i);
  }
  throw new Error('Unbalanced block');
}

function colorDecls(body) {
  const withoutKeyframes = body.replace(/@keyframes[^{]+\{[^}]*(\{[^}]*\}[^}]*)*\}/g, '');
  const decls = [...withoutKeyframes.matchAll(/(--color-[a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)];
  const map = new Map();
  const dupes = [];
  for (const [, name, value] of decls) {
    if (map.has(name)) dupes.push(name);
    map.set(name, value.toLowerCase());
  }
  return { map, dupes };
}

const dark = colorDecls(block(/@theme\s*\{/));
const light = colorDecls(block(/:root\[data-theme='light'\]\s*\{/));

console.log('\nDuplicate tokens');
if (dark.dupes.length) fail(`dark duplicates: ${dark.dupes.join(', ')}`);
else pass(`dark: ${dark.map.size} color tokens, no duplicates`);
if (light.dupes.length) fail(`light duplicates: ${light.dupes.join(', ')}`);
else pass(`light: ${light.map.size} color tokens, no duplicates`);

console.log('\nTheme parity');
const onlyDark = [...dark.map.keys()].filter((k) => !light.map.has(k));
const onlyLight = [...light.map.keys()].filter((k) => !dark.map.has(k));
if (onlyDark.length) fail(`missing in light: ${onlyDark.join(', ')}`);
if (onlyLight.length) fail(`missing in dark: ${onlyLight.join(', ')}`);
if (!onlyDark.length && !onlyLight.length) pass('every color token exists in both themes');

// ── Contrast ──────────────────────────────────────────────────────────────
function luminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** [foreground, background, minimum ratio, note] — 4.5 body text, 3 large/bold text & UI graphics. */
const PAIRS = [
  ...['bg', 'surface', 'surface-elevated', 'surface-hover', 'surface-sunken'].flatMap((bg) => [
    ['fg', bg, 4.5],
    ['fg-muted', bg, 4.5],
    ['fg-subtle', bg, 4.5],
    ['accent-text', bg, 4.5],
  ]),
  ['fg-on-accent', 'accent-solid', 4.5],
  ['fg-on-accent', 'accent-solid-hover', 4.5],
  ['fg-on-accent', 'danger-solid', 4.5],
  ['fg-on-accent', 'danger-solid-hover', 4.5],
  ['accent-text', 'accent-subtle', 4.5],
  ['success-text', 'success-subtle', 4.5],
  ['warning-text', 'warning-subtle', 4.5],
  ['danger-text', 'danger-subtle', 4.5],
  ['success-text', 'surface', 4.5],
  ['warning-text', 'surface', 4.5],
  ['danger-text', 'surface', 4.5],
  ['fg', 'selection', 4.5],
  ['fg', 'accent-subtle', 4.5],
  // UI graphics (indicators, focus ring, chart marks): 3:1 against surface
  ['ring', 'bg', 3],
  ['ring', 'surface', 3],
  ...['critical', 'high', 'medium', 'low'].map((s) => [`severity-${s}`, 'surface', 3]),
  ...['a', 'b', 'c', 'd', 'e'].map((r) => [`rating-${r}`, 'surface', 3, 'light mode: paired with letter label']),
  // Rating tiles: large bold letter on solid fill
  ...['a', 'b', 'c', 'd', 'e'].map((r) => ['fg-on-status', `rating-${r}`, 3]),
  ['border-strong', 'surface', 1.4, 'input borders are reinforced by fill'],
];

/** Light-mode exceptions documented in docs/COLOR_TOKENS.md (always paired with a text label). */
const LIGHT_GRAPHIC_EXCEPTIONS = new Set(['severity-medium|surface', 'rating-b|surface', 'rating-c|surface', 'rating-d|surface']);

for (const [themeName, map] of [['dark', dark.map], ['light', light.map]]) {
  console.log(`\nContrast (${themeName})`);
  for (const [fgName, bgName, min] of PAIRS) {
    const fg = map.get(`--color-${fgName}`);
    const bg = map.get(`--color-${bgName}`);
    if (!fg || !bg) {
      fail(`${fgName} on ${bgName}: token missing`);
      continue;
    }
    const ratio = contrast(fg, bg);
    const label = `${fgName} on ${bgName}: ${ratio.toFixed(2)} (min ${min})`;
    if (ratio >= min) pass(label);
    else if (themeName === 'light' && LIGHT_GRAPHIC_EXCEPTIONS.has(`${fgName}|${bgName}`))
      console.log(`  ~ ${label} — documented exception (label always present)`);
    else fail(label);
  }
}

// ── Hardcoded colors / default palette classes outside tokens ─────────────
console.log('\nHardcoded colors in source');
const SRC = join(root, 'src');
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|css)$/.test(name) && p !== tokensPath) files.push(p);
  }
})(SRC);

const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![\w-])/;
const PALETTE_CLASS =
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/;
// Third-party brand marks keep their official colors (Google's sign-in mark), so they are not theme tokens.
const BRAND_MARK_EXCEPTIONS = new Set([join(SRC, 'components/auth/google-mark.tsx')]);

let offenders = 0;
for (const file of files) {
  if (BRAND_MARK_EXCEPTIONS.has(file)) continue;
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (HEX.test(line) || PALETTE_CLASS.test(line)) {
        offenders += 1;
        fail(`${relative(root, file)}:${i + 1}: ${line.trim().slice(0, 100)}`);
      }
    });
}
if (!offenders) pass(`${files.length} source files scanned, no hardcoded colors`);

console.log(failures ? `\n${failures} check(s) failed.\n` : '\nAll token checks passed.\n');
process.exit(failures ? 1 : 0);
