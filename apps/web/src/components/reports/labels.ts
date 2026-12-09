import type { ReportFormat, ReportStatus } from '@/modules/reports/schemas';

export { REPORT_STATUS_LABEL, REPORT_TYPE_LABEL, REPORT_TYPE_DESCRIPTION, REPORT_SECTION_LABEL, CSV_DATASET_LABEL, REPORT_STAGE_LABEL } from '@/modules/reports/schemas';

export const STATUS_TONE: Record<ReportStatus, 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'outline'> = {
  PENDING: 'warning',
  QUEUED: 'neutral',
  GENERATING: 'accent',
  COMPLETED: 'success',
  FAILED: 'danger',
  EXPIRED: 'outline',
};

export const FORMAT_LABEL: Record<ReportFormat, string> = { PDF: 'PDF', CSV: 'CSV', JSON: 'JSON' };

export const FORMAT_DESCRIPTION: Record<ReportFormat, string> = {
  PDF: 'A formatted document to read, print or share.',
  CSV: 'A table for Excel or another spreadsheet.',
  JSON: 'Structured data for other tools, with a versioned schema.',
};

/** Byte counts for people: "84 KB". */
export function formatBytes(bytes: number | null, tag: string): string {
  if (bytes === null) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(tag, { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value)} ${units[unit]}`;
}
