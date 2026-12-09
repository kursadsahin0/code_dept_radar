/*
 * CSV writer of the exports (docs/EXPORT_SECURITY.md, "CSV").
 *
 * Format: RFC 4180 with CRLF line ends, a UTF-8 byte order mark so Excel reads the encoding, and a
 * comma or a semicolon between columns. A field is quoted when it holds the separator, a quote or
 * a line break; quotes inside it are doubled.
 *
 * Formula injection: a spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` as a formula,
 * also after leading tabs, carriage returns or spaces. A text field that starts that way is
 * prefixed with an apostrophe, which spreadsheets show as text and never evaluate. Numbers the
 * application itself computed are written as numbers and are never prefixed, so `-5` stays `-5`.
 */

export type CsvValue = string | number | boolean | null | undefined;
export type CsvDelimiter = 'COMMA' | 'SEMICOLON';

export const CSV_BOM = '﻿';
const SEPARATOR: Record<CsvDelimiter, string> = { COMMA: ',', SEMICOLON: ';' };
const FORMULA_START = /^[\t\r\n ]*[=+\-@]/;
const FORMULA_CONTROL = /^[\t\r]/;

/** A text value made safe for a spreadsheet. Values that cannot be a formula are returned unchanged. */
export function neutralizeFormula(value: string): string {
  return FORMULA_START.test(value) || FORMULA_CONTROL.test(value) ? `'${value}` : value;
}

export function csvField(value: CsvValue, delimiter: CsvDelimiter = 'COMMA'): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const text = neutralizeFormula(value);
  return text.includes(SEPARATOR[delimiter]) || /["\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const csvRow = (values: readonly CsvValue[], delimiter: CsvDelimiter = 'COMMA'): string => `${values.map((value) => csvField(value, delimiter)).join(SEPARATOR[delimiter])}\r\n`;

/**
 * Collects a CSV file piece by piece, so the rows of a large export are encoded as they are read
 * from the database and the rows themselves are not kept.
 */
export class CsvWriter {
  private readonly chunks: Buffer[] = [];
  private pending = '';
  rows = 0;

  constructor(
    private readonly delimiter: CsvDelimiter,
    header: readonly string[],
  ) {
    this.pending = CSV_BOM + csvRow(header, delimiter);
  }

  write(values: readonly CsvValue[]): void {
    this.pending += csvRow(values, this.delimiter);
    this.rows += 1;
    if (this.pending.length > 64 * 1024) this.flush();
  }

  private flush(): void {
    if (this.pending) this.chunks.push(Buffer.from(this.pending, 'utf8'));
    this.pending = '';
  }

  end(): Buffer {
    this.flush();
    return Buffer.concat(this.chunks);
  }
}
