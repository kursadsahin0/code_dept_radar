/*
 * The format-neutral content of a report: sections of blocks. The PDF renderer draws it, the
 * detail page lists its sections, and the stored summary is taken from it. Every value in it is
 * already formatted text in the report's language.
 */

export type Tone = 'positive' | 'negative' | 'neutral' | 'warning';
/** Chart color roles; the renderer maps them to its palette. */
export type ChartColor = 'primary' | 'critical' | 'high' | 'medium' | 'low' | 'info' | 'positive' | 'muted' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6';

export type Kpi = { label: string; value: string; hint?: string | undefined; tone?: Tone | undefined };
export type Column = { label: string; /** Relative width. */ width: number; align?: 'left' | 'right' | undefined; mono?: boolean | undefined };

export type Block =
  | { kind: 'kpis'; items: Kpi[] }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: { text: string; tone?: Tone | undefined }[] }
  | { kind: 'note'; text: string; tone?: Tone | undefined }
  | { kind: 'table'; columns: Column[]; rows: string[][]; empty: string }
  /** One item described by labelled fields, kept on one page when it fits. */
  | { kind: 'record'; title: string; badge?: { text: string; color: ChartColor } | undefined; fields: [string, string][] }
  /** Horizontal bars: one value per label. */
  | { kind: 'bars'; title: string; items: { label: string; value: number; display: string; color: ChartColor }[]; empty: string }
  /** Values per analysis, in order; a null value leaves a gap. */
  | { kind: 'chart'; title: string; style: 'line' | 'stacked'; labels: string[]; series: { label: string; color: ChartColor; values: (number | null)[] }[]; format: 'integer' | 'decimal' | 'score' | 'effort'; empty: string; domain?: [number, number] | undefined };

export type Section = { id: string; title: string; blocks: Block[] };

export type ReportDocument = {
  title: string;
  /** The report type, as a label. */
  kind: string;
  /** Lines of the cover page: project, repository, branch, analyses, generation time… */
  meta: { label: string; value: string }[];
  sections: Section[];
  /** Printed at the bottom of every page. */
  footer: string;
};

/** The small digest stored with a report for its detail page. */
export type ReportSummary = { sections: { id: string; title: string }[]; kpis: Kpi[]; meta: { label: string; value: string }[]; rows?: number | undefined; pages?: number | undefined };
