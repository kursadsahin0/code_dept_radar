'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

/*
 * Filters of the analytics page. The selection lives in the URL, so a view can be shared and
 * reloaded, and every change is answered by the server: the browser never filters data itself.
 */

export type FilterOption = { value: string; label: string };
export type FilterValues = { range: string; from: string; to: string; branch: string; severity: string; category: string; language: string; status: string };

const field = 'focus-ring h-(--control-sm) rounded-md border border-border bg-surface px-2 text-label text-fg';

function Choice({ label, value, options, onChange, className }: { label: string; value: string; options: FilterOption[]; onChange: (value: string) => void; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1 text-caption text-fg-muted', className)}>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)} className={field}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

export function AnalyticsFilters({
  values,
  defaults,
  timeZone,
  ranges,
  branches,
  severities,
  categories,
  languages,
  statuses,
}: {
  values: FilterValues;
  /** Values that need no query parameter. */
  defaults: Pick<FilterValues, 'range' | 'branch'>;
  /** Time zone the server used for this render. */
  timeZone: string;
  ranges: FilterOption[];
  branches: FilterOption[];
  severities: FilterOption[];
  categories: FilterOption[];
  languages: FilterOption[];
  statuses: FilterOption[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [custom, setCustom] = useState({ from: values.from, to: values.to });
  const [choosing, setChoosing] = useState(values.range === 'custom');

  const go = (changes: Partial<FilterValues>, replace = false) => {
    const next = new URLSearchParams(searchParams.toString());
    const merged = { ...values, ...changes };
    for (const [key, value] of Object.entries(merged)) {
      const isDefault = (key === 'range' || key === 'branch') && value === defaults[key];
      if (value && !isDefault) next.set(key, value);
      else next.delete(key);
    }
    if (merged.range !== 'custom') {
      next.delete('from');
      next.delete('to');
    }
    // Days are counted in the viewer's own time zone.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && zone !== 'UTC') next.set('tz', zone);
    else next.delete('tz');
    const query = next.toString();
    const href = query ? `${pathname}?${query}` : pathname;
    startTransition(() => (replace ? router.replace(href, { scroll: false }) : router.push(href, { scroll: false })));
  };

  // The server cannot know the browser's time zone on the first request: ask again with it once.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && zone !== timeZone) {
      const next = new URLSearchParams(window.location.search);
      next.set('tz', zone);
      router.replace(`${window.location.pathname}?${next.toString()}`, { scroll: false });
    }
  }, [router, timeZone]);

  const active = [values.severity, values.category, values.language, values.status].filter(Boolean).length + (values.range !== defaults.range ? 1 : 0) + (values.branch !== defaults.branch ? 1 : 0);
  const validCustom = Boolean(custom.from && custom.to && custom.from <= custom.to);

  return (
    <div role="search" aria-label={t('Filter analytics')} aria-busy={pending} className={cn('flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 transition-opacity', pending && 'opacity-70')}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Choice
          label={t('Date range')}
          value={choosing ? 'custom' : values.range}
          options={ranges}
          onChange={(range) => {
            setChoosing(range === 'custom');
            if (range !== 'custom') go({ range, from: '', to: '' });
          }}
        />
        <Choice label={t('Branch')} value={values.branch} options={branches} onChange={(branch) => go({ branch })} />
        <Choice label={t('Severity')} value={values.severity} options={severities} onChange={(severity) => go({ severity })} />
        <Choice label={t('Category')} value={values.category} options={categories} onChange={(category) => go({ category })} />
        <Choice label={t('Language')} value={values.language} options={languages} onChange={(language) => go({ language })} />
        <Choice label={t('Analysis status')} value={values.status} options={statuses} onChange={(status) => go({ status })} />
      </div>
      {choosing ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (validCustom) go({ range: 'custom', from: custom.from, to: custom.to });
          }}
        >
          <label className="flex flex-col gap-1 text-caption text-fg-muted">
            {t('From')}
            <input type="date" required value={custom.from} max={custom.to || undefined} onChange={(event) => setCustom((current) => ({ ...current, from: event.target.value }))} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-caption text-fg-muted">
            {t('To')}
            <input type="date" required value={custom.to} min={custom.from || undefined} onChange={(event) => setCustom((current) => ({ ...current, to: event.target.value }))} className={field} />
          </label>
          <Button type="submit" size="sm" disabled={!validCustom || pending}>{t('Apply range')}</Button>
          <p className="basis-full text-caption text-fg-subtle">{t('Both days are included, in your time zone ({zone}).', { zone: timeZone })}</p>
        </form>
      ) : null}
      {active > 0 ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-caption text-fg-muted">{t('{count} filters applied', { count: active })}</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setChoosing(false);
              go({ range: defaults.range, from: '', to: '', branch: defaults.branch, severity: '', category: '', language: '', status: '' });
            }}
          >
            {t('Reset filters')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
