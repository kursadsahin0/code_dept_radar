import 'server-only';

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import PDFDocument from 'pdfkit';

import { createFormat } from '@/lib/format';
import { createT } from '@/lib/i18n/translate';
import type { Block, ChartColor, ReportDocument, Tone } from '@/modules/reports/document';

/*
 * Server-side PDF rendering of a report document (docs/P11_REPORTS_EXPORT.md, "PDF").
 *
 * PDFKit writes the file directly — no browser, no HTML — so there is no markup to inject into:
 * every value is drawn as plain text. The text font is Geist (the interface font, shipped by the
 * `geist` package), embedded and subset, which covers Turkish and the other Latin languages.
 * Colors are read from the design tokens (tokens.css): the cover uses the dark theme, the pages
 * the light theme, which prints well.
 *
 * Layout: A4, a cover, a table of contents with page numbers and links, one chapter per section,
 * a header and a footer with "page n of m" on every page after the cover. Tables repeat their
 * header after a page break; a row never splits.
 */

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = { top: 64, bottom: 60, left: 50, right: 50 };
const CONTENT_WIDTH = PAGE.width - MARGIN.left - MARGIN.right;
/** A report with more pages than this fails instead of exhausting memory. */
export const MAX_PDF_PAGES = 600;
const MAX_CELL_CHARS = 1500;

type Palette = Record<string, string>;
const LIGHT = ['bg', 'surface', 'surface-sunken', 'fg', 'fg-muted', 'fg-subtle', 'border', 'border-subtle', 'accent', 'accent-text', 'success', 'success-text', 'warning', 'warning-text', 'danger', 'danger-text', 'chart-track', 'chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6', 'chart-other', 'severity-critical', 'severity-high', 'severity-medium', 'severity-low', 'severity-info'] as const;
const DARK = ['bg', 'surface', 'fg', 'fg-muted', 'fg-subtle', 'border', 'accent', 'accent-text'] as const;

/** Declarations of one theme block of tokens.css. */
function themeTokens(css: string, selector: RegExp): Palette {
  const match = selector.exec(css);
  if (!match) throw new Error('Theme block not found in tokens.css');
  let depth = 0;
  let index = css.indexOf('{', match.index);
  const start = index;
  for (; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}' && --depth === 0) break;
  }
  const body = css.slice(start, index);
  const out: Palette = {};
  for (const [, name, value] of body.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{3,8})\s*;/gi)) if (name && value && !(name in out)) out[name] = value;
  return out;
}

let palettes: Promise<{ light: Palette; dark: Palette }> | null = null;
function loadPalettes() {
  palettes ??= readFile(path.join(process.cwd(), 'src/styles/tokens.css'), 'utf8').then((css) => {
    const light = themeTokens(css, /:root\[data-theme='light'\]\s*\{/);
    const dark = themeTokens(css, /@theme\s*\{/);
    // A light value missing from the light block falls back to the shared (dark) one.
    for (const name of LIGHT) light[name] ??= dark[name] as string;
    for (const name of [...LIGHT, ...DARK]) if (!light[name] && !dark[name]) throw new Error(`Token --color-${name} not found in tokens.css`);
    return { light, dark };
  });
  return palettes;
}

/** Directory of the Geist font files. */
function fontDirectory(): string {
  const local = path.join(process.cwd(), 'node_modules', 'geist', 'dist', 'fonts');
  if (existsSync(local)) return local;
  return path.join(path.dirname(createRequire(import.meta.url).resolve('geist/font/sans')), 'fonts');
}

const FONTS = { regular: 'geist-sans/Geist-Regular.ttf', medium: 'geist-sans/Geist-Medium.ttf', bold: 'geist-sans/Geist-SemiBold.ttf', mono: 'geist-mono/GeistMono-Regular.ttf' } as const;
type FontName = keyof typeof FONTS;

export type PdfOptions = { locale: 'en' | 'tr'; author: string; /** Uncompressed streams, for tests that read the file. */ compress?: boolean };
export type PdfResult = { buffer: Buffer; pages: number };

export async function renderPdf(document: ReportDocument, options: PdfOptions): Promise<PdfResult> {
  const { light, dark } = await loadPalettes();
  const t = createT(options.locale);
  const f = createFormat(options.locale);
  const decimal = new Intl.NumberFormat(f.tag, { maximumFractionDigits: 1 });
  const directory = fontDirectory();

  const doc = new PDFDocument({
    size: 'A4',
    margins: MARGIN,
    autoFirstPage: false,
    bufferPages: true,
    compress: options.compress ?? true,
    pdfVersion: '1.7',
    lang: options.locale === 'tr' ? 'tr-TR' : 'en-US',
    displayTitle: true,
    info: { Title: document.title, Subject: document.kind, Author: options.author, Creator: 'Code Debt Radar', Producer: 'Code Debt Radar' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<void>((resolve, reject) => {
    doc.on('end', resolve);
    doc.on('error', reject);
  });
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, path.join(directory, file));

  const fontOf = (name: FontName) => {
    doc.font(name);
    return (doc as unknown as { _font: { font: { hasGlyphForCodePoint(code: number): boolean } } })._font.font;
  };
  /** Text the font can draw: a character it has no glyph for (an emoji in a title) becomes "?". */
  const safe = (text: string, font: FontName = 'regular') => {
    const glyphs = fontOf(font);
    let out = '';
    for (const char of text.length > MAX_CELL_CHARS ? `${text.slice(0, MAX_CELL_CHARS)}…` : text) {
      const code = char.codePointAt(0) ?? 63;
      out += code === 10 || glyphs.hasGlyphForCodePoint(code) ? char : '?';
    }
    return out;
  };
  const write = (text: string, x: number, y: number, style: { font?: FontName; size?: number; color?: string; width?: number; align?: 'left' | 'right' | 'center'; lineGap?: number }) => {
    const font = style.font ?? 'regular';
    doc.font(font).fontSize(style.size ?? 9.5).fillColor(style.color ?? (light.fg as string));
    doc.text(safe(text, font), x, y, { width: style.width ?? CONTENT_WIDTH, align: style.align ?? 'left', lineGap: style.lineGap ?? 1.5 });
  };
  const measure = (text: string, style: { font?: FontName; size?: number; width: number; lineGap?: number }) => {
    const font = style.font ?? 'regular';
    doc.font(font).fontSize(style.size ?? 9.5);
    return doc.heightOfString(safe(text, font), { width: style.width, lineGap: style.lineGap ?? 1.5 });
  };

  const color = (role: ChartColor): string =>
    ({ primary: light.accent, critical: light['severity-critical'], high: light['severity-high'], medium: light['severity-medium'], low: light['severity-low'], info: light['severity-info'], positive: light.success, muted: light['chart-other'], c1: light['chart-1'], c2: light['chart-2'], c3: light['chart-3'], c4: light['chart-4'], c5: light['chart-5'], c6: light['chart-6'] })[role] as string;
  const toneColor = (tone: Tone | undefined) => (tone === 'positive' ? light['success-text'] : tone === 'negative' ? light['danger-text'] : tone === 'warning' ? light['warning-text'] : light.fg) as string;

  // ── Cover ──
  doc.addPage({ margin: 0 });
  doc.rect(0, 0, PAGE.width, PAGE.height).fill(dark.bg as string);
  doc.rect(MARGIN.left, 120, 36, 4).fill(dark.accent as string);
  write(t('Code Debt Radar'), MARGIN.left, 92, { font: 'medium', size: 10, color: dark['fg-muted'] as string });
  write(document.kind.toLocaleUpperCase(options.locale === 'tr' ? 'tr-TR' : 'en-US'), MARGIN.left, 150, { font: 'medium', size: 10, color: dark['accent-text'] as string });
  write(document.title, MARGIN.left, 170, { font: 'bold', size: 28, color: dark.fg as string, lineGap: 4 });
  let coverY = 170 + measure(document.title, { font: 'bold', size: 28, width: CONTENT_WIDTH, lineGap: 4 }) + 40;
  for (const line of document.meta) {
    write(line.label, MARGIN.left, coverY, { size: 9, color: dark['fg-subtle'] as string, width: 140 });
    write(line.value, MARGIN.left + 150, coverY, { font: 'medium', size: 10, color: dark.fg as string, width: CONTENT_WIDTH - 150 });
    coverY += Math.max(18, measure(line.value, { font: 'medium', size: 10, width: CONTENT_WIDTH - 150 }) + 8);
  }
  write(t('Generated from stored analysis results. Estimated effort is a planning estimate, not time spent. This report contains no source code.'), MARGIN.left, PAGE.height - 110, { size: 8.5, color: dark['fg-subtle'] as string });

  // ── Contents (filled in once the chapters are laid out) ──
  doc.addPage();
  const contentsPage = doc.bufferedPageRange().count - 1;

  // ── Chapters ──
  const bottom = PAGE.height - MARGIN.bottom;
  let y = MARGIN.top;
  const newPage = () => {
    doc.addPage();
    if (doc.bufferedPageRange().count > MAX_PDF_PAGES) throw new PdfTooLargeError();
    y = MARGIN.top;
  };
  const ensure = (height: number) => {
    if (y + height > bottom) newPage();
  };

  const kpis = (block: Extract<Block, { kind: 'kpis' }>) => {
    const perRow = Math.min(4, block.items.length);
    const gap = 8;
    const width = (CONTENT_WIDTH - gap * (perRow - 1)) / perRow;
    for (let start = 0; start < block.items.length; start += perRow) {
      const row = block.items.slice(start, start + perRow);
      const height = 30 + Math.max(...row.map((item) => measure(item.value, { font: 'bold', size: 15, width: width - 20 }) + (item.hint ? measure(item.hint, { size: 7.5, width: width - 20 }) + 3 : 0)));
      ensure(height + gap);
      row.forEach((item, index) => {
        const x = MARGIN.left + index * (width + gap);
        doc.roundedRect(x, y, width, height, 4).lineWidth(0.6).fillAndStroke(light['surface-sunken'] as string, light['border-subtle'] as string);
        write(item.label, x + 10, y + 9, { size: 7.5, color: light['fg-muted'] as string, width: width - 20 });
        write(item.value, x + 10, y + 21, { font: 'bold', size: 15, color: toneColor(item.tone), width: width - 20 });
        if (item.hint) write(item.hint, x + 10, y + 24 + measure(item.value, { font: 'bold', size: 15, width: width - 20 }), { size: 7.5, color: light['fg-subtle'] as string, width: width - 20 });
      });
      y += height + gap;
    }
    y += 4;
  };

  const paragraph = (text: string, size = 9.5, tint = light.fg as string) => {
    const height = measure(text, { size, width: CONTENT_WIDTH, lineGap: 2.5 });
    ensure(Math.min(height, 120));
    if (y + height > bottom) {
      // A paragraph longer than the rest of the page flows on; PDFKit breaks it at the margin.
      doc.font('regular').fontSize(size).fillColor(tint).text(safe(text), MARGIN.left, y, { width: CONTENT_WIDTH, lineGap: 2.5 });
      y = doc.y + 8;
      return;
    }
    write(text, MARGIN.left, y, { size, color: tint, lineGap: 2.5 });
    y += height + 8;
  };

  const bullets = (block: Extract<Block, { kind: 'bullets' }>) => {
    for (const item of block.items) {
      const height = measure(item.text, { width: CONTENT_WIDTH - 16, lineGap: 2.5 });
      ensure(height + 6);
      doc.circle(MARGIN.left + 3, y + 5.5, 2.2).fill(item.tone && item.tone !== 'neutral' ? toneColor(item.tone) : (light.accent as string));
      write(item.text, MARGIN.left + 14, y, { width: CONTENT_WIDTH - 16, lineGap: 2.5 });
      y += height + 6;
    }
    y += 4;
  };

  const note = (block: Extract<Block, { kind: 'note' }>) => {
    const height = measure(block.text, { size: 8.5, width: CONTENT_WIDTH - 24, lineGap: 2 }) + 14;
    ensure(height + 8);
    doc.rect(MARGIN.left, y, CONTENT_WIDTH, height).fill(light['surface-sunken'] as string);
    doc.rect(MARGIN.left, y, 2.5, height).fill(block.tone === 'warning' ? (light.warning as string) : block.tone === 'negative' ? (light.danger as string) : (light.accent as string));
    write(block.text, MARGIN.left + 14, y + 7, { size: 8.5, color: light['fg-muted'] as string, width: CONTENT_WIDTH - 24, lineGap: 2 });
    y += height + 10;
  };

  const table = (block: Extract<Block, { kind: 'table' }>) => {
    const total = block.columns.reduce((sum, column) => sum + column.width, 0);
    const widths = block.columns.map((column) => (column.width / total) * CONTENT_WIDTH);
    const pad = 5;
    const hasHeader = block.columns.some((column) => column.label);
    const cellFont = (index: number): FontName => (block.columns[index]?.mono ? 'mono' : 'regular');
    const cellSize = (index: number) => (block.columns[index]?.mono ? 7.8 : 8.5);
    const header = () => {
      if (!hasHeader) return;
      const height = Math.max(...block.columns.map((column, index) => measure(column.label, { font: 'medium', size: 7.8, width: (widths[index] as number) - pad * 2 }))) + 10;
      ensure(height + 20);
      doc.rect(MARGIN.left, y, CONTENT_WIDTH, height).fill(light['surface-sunken'] as string);
      let x = MARGIN.left;
      block.columns.forEach((column, index) => {
        write(column.label, x + pad, y + 5, { font: 'medium', size: 7.8, color: light['fg-muted'] as string, width: (widths[index] as number) - pad * 2, align: column.align ?? 'left' });
        x += widths[index] as number;
      });
      y += height;
    };
    header();
    if (block.rows.length === 0) {
      ensure(24);
      write(block.empty, MARGIN.left + pad, y + 7, { size: 8.5, color: light['fg-subtle'] as string });
      y += 30;
      return;
    }
    for (const row of block.rows) {
      const height = Math.max(...row.map((cell, index) => measure(cell, { font: cellFont(index), size: cellSize(index), width: (widths[index] as number) - pad * 2 }))) + 9;
      if (y + height > bottom) {
        newPage();
        header();
      }
      let x = MARGIN.left;
      row.forEach((cell, index) => {
        write(cell, x + pad, y + 4.5, { font: cellFont(index), size: cellSize(index), width: (widths[index] as number) - pad * 2, align: block.columns[index]?.align ?? 'left' });
        x += widths[index] as number;
      });
      y += height;
      doc.moveTo(MARGIN.left, y).lineTo(MARGIN.left + CONTENT_WIDTH, y).lineWidth(0.4).stroke(light['border-subtle'] as string);
    }
    y += 12;
  };

  const record = (block: Extract<Block, { kind: 'record' }>) => {
    const labelWidth = 110;
    const valueWidth = CONTENT_WIDTH - labelWidth - 24;
    const titleHeight = measure(block.title, { font: 'bold', size: 10, width: CONTENT_WIDTH - 110 });
    const fieldHeights = block.fields.map(([label, value]) => Math.max(measure(label, { size: 8, width: labelWidth }), measure(value, { size: 8.5, width: valueWidth })) + 4);
    const height = 16 + titleHeight + fieldHeights.reduce((a, b) => a + b, 0) + 8;
    // Kept on one page unless it is longer than a page.
    ensure(Math.min(height, bottom - MARGIN.top));
    doc.rect(MARGIN.left, y, 2.5, Math.min(height, bottom - y)).fill(block.badge ? color(block.badge.color) : (light.border as string));
    write(block.title, MARGIN.left + 12, y + 6, { font: 'bold', size: 10, width: CONTENT_WIDTH - 110 });
    if (block.badge) write(block.badge.text, MARGIN.left + CONTENT_WIDTH - 90, y + 7, { font: 'medium', size: 8, color: color(block.badge.color), width: 90, align: 'right' });
    y += 12 + titleHeight;
    block.fields.forEach(([label, value], index) => {
      const fieldHeight = fieldHeights[index] as number;
      if (y + fieldHeight > bottom) newPage();
      write(label, MARGIN.left + 12, y, { size: 8, color: light['fg-muted'] as string, width: labelWidth });
      write(value, MARGIN.left + 12 + labelWidth + 8, y, { size: 8.5, width: valueWidth });
      y += fieldHeight;
    });
    y += 14;
  };

  const chartValue = (format: Extract<Block, { kind: 'chart' }>['format'], value: number) => (format === 'effort' ? f.formatEffort(value) : format === 'decimal' ? decimal.format(value) : f.formatInteger(Math.round(value)));

  const bars = (block: Extract<Block, { kind: 'bars' }>) => {
    ensure(40);
    write(block.title, MARGIN.left, y, { font: 'medium', size: 9 });
    y += 16;
    if (block.items.length === 0) {
      write(block.empty, MARGIN.left, y, { size: 8.5, color: light['fg-subtle'] as string });
      y += 20;
      return;
    }
    const max = Math.max(...block.items.map((item) => item.value), 1);
    const labelWidth = 150;
    const valueWidth = 60;
    const barWidth = CONTENT_WIDTH - labelWidth - valueWidth - 12;
    for (const item of block.items) {
      ensure(16);
      write(item.label, MARGIN.left, y + 1, { size: 8.5, width: labelWidth - 6 });
      doc.rect(MARGIN.left + labelWidth, y + 2, barWidth, 9).fill(light['chart-track'] as string);
      doc.rect(MARGIN.left + labelWidth, y + 2, Math.max(1.5, (item.value / max) * barWidth), 9).fill(color(item.color));
      write(item.display, MARGIN.left + labelWidth + barWidth + 8, y + 1, { size: 8.5, width: valueWidth, align: 'right' });
      y += 16;
    }
    y += 10;
  };

  const chart = (block: Extract<Block, { kind: 'chart' }>) => {
    const height = 150;
    ensure(height + 70);
    write(block.title, MARGIN.left, y, { font: 'medium', size: 9 });
    y += 16;
    const values = block.series.flatMap((series) => series.values).filter((value): value is number => value !== null);
    if (block.labels.length === 0 || values.length === 0) {
      write(block.empty, MARGIN.left, y, { size: 8.5, color: light['fg-subtle'] as string });
      y += 22;
      return;
    }
    const stackedMax = block.style === 'stacked' ? Math.max(...block.labels.map((_, index) => block.series.reduce((sum, series) => sum + (series.values[index] ?? 0), 0))) : 0;
    const [low, high] = block.domain ?? [0, Math.max(1, block.style === 'stacked' ? stackedMax : Math.max(...values)) * 1.1];
    const axisWidth = 48;
    const left = MARGIN.left + axisWidth;
    const width = CONTENT_WIDTH - axisWidth;
    const top = y;
    const scaleY = (value: number) => top + height - ((value - low) / (high - low || 1)) * height;
    for (let tick = 0; tick <= 4; tick += 1) {
      const value = low + ((high - low) * tick) / 4;
      const ty = scaleY(value);
      doc.moveTo(left, ty).lineTo(left + width, ty).lineWidth(0.4).stroke(light['border-subtle'] as string);
      write(chartValue(block.format, value), MARGIN.left, ty - 4, { size: 7, color: light['fg-subtle'] as string, width: axisWidth - 6, align: 'right' });
    }
    const count = block.labels.length;
    const step = width / count;
    const xOf = (index: number) => left + step * index + step / 2;
    if (block.style === 'stacked') {
      const barWidth = Math.min(22, step * 0.6);
      block.labels.forEach((_, index) => {
        let base = 0;
        for (const series of block.series) {
          const value = series.values[index] ?? 0;
          if (value <= 0) continue;
          const y1 = scaleY(base + value);
          doc.rect(xOf(index) - barWidth / 2, y1, barWidth, scaleY(base) - y1).fill(color(series.color));
          base += value;
        }
      });
    } else {
      for (const series of block.series) {
        let drawing = false;
        series.values.forEach((value, index) => {
          if (value === null) {
            drawing = false;
            return;
          }
          if (drawing) doc.lineTo(xOf(index), scaleY(value));
          else doc.moveTo(xOf(index), scaleY(value));
          drawing = true;
        });
        doc.lineWidth(1.6).stroke(color(series.color));
        series.values.forEach((value, index) => {
          if (value !== null && count <= 40) doc.circle(xOf(index), scaleY(value), 2).fill(color(series.color));
        });
      }
    }
    // At most eight labels on the axis; every value is also in the table of the section or the JSON.
    const every = Math.max(1, Math.ceil(count / 8));
    block.labels.forEach((label, index) => {
      if (index % every === 0 || index === count - 1) write(label, xOf(index) - 36, top + height + 4, { size: 6.5, color: light['fg-subtle'] as string, width: 72, align: 'center' });
    });
    y = top + height + 20;
    let legendX = left;
    for (const series of block.series) {
      doc.font('regular').fontSize(7.5);
      const labelWidth = doc.widthOfString(safe(series.label)) + 20;
      if (legendX + labelWidth > left + width) {
        legendX = left;
        y += 12;
      }
      doc.rect(legendX, y + 2, 8, 5).fill(color(series.color));
      write(series.label, legendX + 11, y, { size: 7.5, color: light['fg-muted'] as string, width: labelWidth });
      legendX += labelWidth + 6;
    }
    y += 22;
  };

  const draw = (block: Block) => {
    switch (block.kind) {
      case 'kpis':
        return kpis(block);
      case 'paragraph':
        return paragraph(block.text);
      case 'bullets':
        return bullets(block);
      case 'note':
        return note(block);
      case 'table':
        return table(block);
      case 'record':
        return record(block);
      case 'bars':
        return bars(block);
      case 'chart':
        return chart(block);
    }
  };

  const chapters: { title: string; page: number; destination: string }[] = [];
  // Chapters follow each other; a chapter heading starts a new page only when too little of the page is left.
  document.sections.forEach((section, index) => {
    if (index === 0) newPage();
    else {
      y += 18;
      ensure(170);
    }
    const destination = `section-${index + 1}`;
    doc.addNamedDestination(destination, 'XYZ', MARGIN.left, PAGE.height - y + 10, null);
    chapters.push({ title: section.title, page: doc.bufferedPageRange().count - 1, destination });
    doc.outline.addItem(safe(section.title));
    write(String(index + 1).padStart(2, '0'), MARGIN.left, y, { font: 'medium', size: 9, color: light.accent as string });
    write(section.title, MARGIN.left, y + 13, { font: 'bold', size: 17 });
    y += 13 + measure(section.title, { font: 'bold', size: 17, width: CONTENT_WIDTH }) + 14;
    if (section.blocks.length === 0) paragraph(t('No data for this section.'), 9.5, light['fg-subtle'] as string);
    for (const block of section.blocks) draw(block);
  });
  if (document.sections.length === 0) {
    newPage();
    paragraph(t('This report has no sections.'));
  }

  // Contents.
  doc.switchToPage(contentsPage);
  write(t('Contents'), MARGIN.left, MARGIN.top, { font: 'bold', size: 17 });
  let contentsY = MARGIN.top + 40;
  chapters.forEach((chapter, index) => {
    const label = `${String(index + 1).padStart(2, '0')}   ${chapter.title}`;
    write(label, MARGIN.left, contentsY, { size: 10.5, width: CONTENT_WIDTH - 50 });
    write(String(chapter.page + 1), MARGIN.left + CONTENT_WIDTH - 50, contentsY, { size: 10.5, width: 50, align: 'right', color: light['fg-muted'] as string });
    doc.goTo(MARGIN.left, contentsY - 2, CONTENT_WIDTH, 16, chapter.destination);
    doc.moveTo(MARGIN.left, contentsY + 17).lineTo(MARGIN.left + CONTENT_WIDTH, contentsY + 17).lineWidth(0.4).stroke(light['border-subtle'] as string);
    contentsY += 26;
  });

  // Header and footer on every page but the cover. The bottom margin is lifted while the footer
  // is written, so PDFKit does not treat text below it as overflow and add a page.
  const { count } = doc.bufferedPageRange();
  for (let page = 1; page < count; page += 1) {
    doc.switchToPage(page);
    const margins = doc.page.margins;
    doc.page.margins = { ...margins, bottom: 0 };
    write(document.title, MARGIN.left, 30, { size: 7.5, color: light['fg-subtle'] as string, width: CONTENT_WIDTH * 0.65 });
    write(document.kind, MARGIN.left + CONTENT_WIDTH * 0.65, 30, { size: 7.5, color: light['fg-subtle'] as string, width: CONTENT_WIDTH * 0.35, align: 'right' });
    doc.moveTo(MARGIN.left, 44).lineTo(MARGIN.left + CONTENT_WIDTH, 44).lineWidth(0.4).stroke(light['border-subtle'] as string);
    doc.moveTo(MARGIN.left, PAGE.height - 42).lineTo(MARGIN.left + CONTENT_WIDTH, PAGE.height - 42).lineWidth(0.4).stroke(light['border-subtle'] as string);
    write(document.footer, MARGIN.left, PAGE.height - 34, { size: 7.5, color: light['fg-subtle'] as string, width: CONTENT_WIDTH * 0.7 });
    write(t('Page {page} of {count}', { page: page + 1, count }), MARGIN.left + CONTENT_WIDTH * 0.7, PAGE.height - 34, { size: 7.5, color: light['fg-subtle'] as string, width: CONTENT_WIDTH * 0.3, align: 'right' });
    doc.page.margins = margins;
  }

  doc.end();
  await finished;
  const buffer = Buffer.concat(chunks);
  assertPdf(buffer);
  return { buffer, pages: count };
}

export class PdfTooLargeError extends Error {
  constructor() {
    super('PDF_TOO_LARGE');
    this.name = 'PdfTooLargeError';
  }
}

/** A minimal validity check of a generated file: header, trailer and at least one page. */
export function assertPdf(buffer: Buffer): void {
  const head = buffer.subarray(0, 8).toString('latin1');
  const tail = buffer.subarray(Math.max(0, buffer.length - 64)).toString('latin1');
  if (!head.startsWith('%PDF-') || !tail.includes('%%EOF') || !buffer.includes('/Type /Page')) throw new Error('The generated PDF is not valid.');
}
