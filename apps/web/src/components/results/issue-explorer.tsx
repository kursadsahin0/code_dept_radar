'use client';

import type { IssueCategory, IssueStatus, Severity } from '@cdr/shared/domain';
import { ISSUE_CATEGORIES, SEVERITIES } from '@cdr/shared/domain';
import { Layers, SearchX, ShieldAlert, Wrench, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';

import { FilePath } from '@/components/analysis/file-path';
import { CATEGORY_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { SeverityBadge } from '@/components/analysis/severity';
import { IssueStatusBadge } from '@/components/analysis/status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyState } from '@/components/ui/state';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n } from '@/lib/i18n/client';
import { localizeIssueText } from '@/lib/i18n/issue-text';
import { cn } from '@/lib/utils';
import { ISSUE_STATES, type IssueSort, type IssueState } from '@/modules/issues/schemas';
import { IssueDrawer } from './issue-drawer';

export type ExplorerIssue = {
  id: string;
  ruleId: string;
  category: IssueCategory;
  severity: Severity;
  confidenceScore: number;
  status: IssueStatus;
  title: string;
  filePath: string;
  startLine: number;
  endLine: number | null;
  effortMinutes: number;
};

export type ExplorerFilters = { kind: string; q: string; severity: string; category: string; status: string; language: string; rule: string; path: string; cmin: string; cmax: string };

const STATE_LABEL: Record<IssueState, string> = { open: 'Open', acknowledged: 'Acknowledged', resolved: 'Resolved', ignored: 'Ignored' };
const DEFAULT_DIRECTION: Record<IssueSort, 'asc' | 'desc'> = { severity: 'desc', confidence: 'desc', effort: 'desc', path: 'asc', line: 'asc' };
const ALL = '__all';
const DEBOUNCE_MS = 300;
/** Parameters of the explorer. Changing any of them returns to the first page. */
const FILTER_KEYS = ['kind', 'q', 'severity', 'category', 'status', 'language', 'rule', 'path', 'cmin', 'cmax'] as const;

function FilterSelect({ label, value, onChange, options, className }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; className?: string }) {
  const { t } = useI18n();
  return (
    <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? '' : next)}>
      <SelectTrigger size="sm" aria-label={label} className={cn('w-full sm:w-40', value && 'border-accent text-fg', className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t('{label}: all', { label })}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

type KindOption = { value: '' | 'debt' | 'security'; label: string; count: number; icon: ReactNode };

/** All issues, technical debt only, or security findings only. Changing it keeps the other filters. */
function KindTabs({ value, options, onChange }: { value: string; options: KindOption[]; onChange: (value: string) => void }) {
  const { t, f } = useI18n();
  return (
    <div role="radiogroup" aria-label={t('Issue type')} className="flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-border bg-surface-sunken p-0.5">
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value || 'all'}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(option.value)}
            className={cn(
              'focus-ring flex h-(--control-sm) shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-caption font-medium whitespace-nowrap transition-colors [&_svg]:size-3.5',
              checked ? 'bg-surface-active text-fg shadow-xs' : 'text-fg-muted hover:text-fg',
              option.value === 'security' && option.count > 0 && !checked && 'text-danger-text',
            )}
          >
            {option.icon}
            {option.label}
            <span className={cn('numeric rounded-xs px-1 text-micro', checked ? 'bg-surface-sunken text-fg' : 'text-fg-subtle')}>{f.formatInteger(option.count)}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Issue list of an analysis with its filters. Filtering, searching, sorting and paging happen on
 * the server: every control only changes the URL, so a view can be shared as a link. The rows on
 * screen are one page; the full issue is loaded when its panel opens.
 */
export function IssueExplorer({
  issues,
  filters,
  sort,
  direction,
  total,
  unfilteredTotal,
  rules,
  kinds,
  languages,
  canTriage,
}: {
  issues: ExplorerIssue[];
  filters: ExplorerFilters;
  sort: IssueSort;
  direction: 'asc' | 'desc';
  total: number;
  unfilteredTotal: number;
  rules: { ruleId: string; issues: number }[];
  kinds: { debt: number; security: number };
  languages: { language: string; label: string }[];
  canTriage: boolean;
}) {
  const { t, f, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState({ q: filters.q, path: filters.path, cmin: filters.cmin, cmax: filters.cmax });
  const selected = searchParams.get('issue');

  const navigate = useCallback(
    (changes: Record<string, string | null>, options: { keepPage?: boolean; push?: boolean } = {}) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      if (!options.keepPage) next.delete('page');
      next.set('tab', 'issues');
      const url = `${pathname}?${next.toString()}`;
      startTransition(() => (options.push ? router.push(url, { scroll: false }) : router.replace(url, { scroll: false })));
    },
    [pathname, router, searchParams],
  );

  // Typed filters are applied after a short pause, not on every keystroke.
  const applied = useRef(text);
  useEffect(() => {
    const changed = (Object.keys(text) as (keyof typeof text)[]).filter((key) => text[key].trim() !== applied.current[key].trim());
    if (changed.length === 0) return;
    const timer = setTimeout(() => {
      applied.current = text;
      navigate(Object.fromEntries(changed.map((key) => [key, text[key].trim()])));
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, navigate]);

  // A change that did not come from typing here (back/forward, a shared link) replaces the typed text.
  useEffect(() => {
    const incoming = { q: filters.q, path: filters.path, cmin: filters.cmin, cmax: filters.cmax };
    if ((Object.keys(incoming) as (keyof typeof incoming)[]).every((key) => incoming[key] === applied.current[key].trim())) return;
    applied.current = incoming;
    setText(incoming);
  }, [filters.q, filters.path, filters.cmin, filters.cmax]);

  const active = FILTER_KEYS.filter((key) => filters[key] !== '');
  const clear = () => {
    const empty = { q: '', path: '', cmin: '', cmax: '' };
    applied.current = empty;
    setText(empty);
    navigate(Object.fromEntries(FILTER_KEYS.map((key) => [key, null])));
  };
  const sortBy = (key: IssueSort) => {
    const nextDirection = sort === key ? (direction === 'asc' ? 'desc' : 'asc') : DEFAULT_DIRECTION[key];
    navigate({ sort: key === 'severity' && nextDirection === 'desc' ? null : key, dir: nextDirection === DEFAULT_DIRECTION[key] ? null : nextDirection });
  };
  /** A category or rule of the other type would hide every issue, so it is cleared with the switch. */
  const chooseKind = (kind: string) => {
    const security = kind === 'security';
    const conflicts = (isSecurity: boolean) => kind !== '' && isSecurity !== security;
    navigate({
      kind,
      ...(filters.category && conflicts(filters.category === 'SECURITY') ? { category: null } : {}),
      ...(filters.rule && conflicts(filters.rule.startsWith('security/')) ? { rule: null } : {}),
    });
  };
  const sortOf = (key: IssueSort) => (sort === key ? direction : false);
  const open = (id: string | null) => navigate({ issue: id }, { keepPage: true, push: id !== null });

  return (
    <div className="flex flex-col gap-3">
      <div role="search" aria-label={t('Filter issues')} className="flex flex-col gap-2">
        <KindTabs
          value={filters.kind}
          onChange={chooseKind}
          options={[
            { value: '', label: t('All issues'), count: kinds.debt + kinds.security, icon: <Layers aria-hidden /> },
            { value: 'debt', label: t('Technical debt'), count: kinds.debt, icon: <Wrench aria-hidden /> },
            { value: 'security', label: t('Security vulnerabilities'), count: kinds.security, icon: <ShieldAlert aria-hidden /> },
          ]}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchInput value={text.q} onValueChange={(q) => setText((current) => ({ ...current, q }))} placeholder={t('Search title, description, rule or path')} aria-label={t('Search issues')} hotkey maxLength={200} className="sm:w-80" />
          <FilterSelect label={t('Severity')} value={filters.severity} onChange={(severity) => navigate({ severity })} options={[...SEVERITIES].reverse().map((value) => ({ value, label: t(SEVERITY_META[value].label) }))} />
          <FilterSelect label={t('Category')} value={filters.category} onChange={(category) => navigate({ category })} options={ISSUE_CATEGORIES.filter((value) => !filters.kind || (value === 'SECURITY') === (filters.kind === 'security')).map((value) => ({ value, label: t(CATEGORY_LABEL[value]) }))} />
          <FilterSelect label={t('Status')} value={filters.status} onChange={(status) => navigate({ status })} options={ISSUE_STATES.map((value) => ({ value, label: t(STATE_LABEL[value]) }))} />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <FilterSelect label={t('Language')} value={filters.language} onChange={(language) => navigate({ language })} options={languages.map((entry) => ({ value: entry.language, label: entry.label }))} />
          <FilterSelect label={t('Rule')} value={filters.rule} onChange={(rule) => navigate({ rule })} options={rules.filter((rule) => !filters.kind || rule.ruleId.startsWith('security/') === (filters.kind === 'security')).map((rule) => ({ value: rule.ruleId, label: `${rule.ruleId} (${f.formatInteger(rule.issues)})` }))} className="sm:w-64" />
          <Input value={text.path} onChange={(event) => setText((current) => ({ ...current, path: event.target.value }))} placeholder={t('File path contains…')} aria-label={t('File path')} maxLength={300} spellCheck={false} className="h-(--control-sm) font-mono text-label sm:w-56" />
          <span className="flex items-center gap-1.5 text-caption text-fg-muted">
            {t('Confidence')}
            <Input value={text.cmin} onChange={(event) => setText((current) => ({ ...current, cmin: event.target.value.replace(/\D/g, '').slice(0, 3) }))} inputMode="numeric" placeholder="0" aria-label={t('Minimum confidence')} className="numeric h-(--control-sm) w-14 text-label" />
            –
            <Input value={text.cmax} onChange={(event) => setText((current) => ({ ...current, cmax: event.target.value.replace(/\D/g, '').slice(0, 3) }))} inputMode="numeric" placeholder="100" aria-label={t('Maximum confidence')} className="numeric h-(--control-sm) w-14 text-label" />
            %
          </span>
          {active.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={clear}>
              <X aria-hidden /> {t('Clear filters')}
            </Button>
          ) : null}
        </div>
      </div>

      <p className="numeric text-caption text-fg-muted" aria-live="polite">
        {active.length > 0 ? t('{count} of {total} issues match', { count: f.formatInteger(total), total: f.formatInteger(unfilteredTotal) }) : t('{count} issues', { count: f.formatInteger(total) })}
      </p>

      {issues.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title={active.length > 0 ? t('No issues match these filters') : t('No issues were detected')}
          description={active.length > 0 ? t('Change or clear the filters to see other issues of this analysis.') : t('The rules that ran on this analysis found nothing to report.')}
          actions={active.length > 0 ? <Button size="sm" onClick={clear}>{t('Clear filters')}</Button> : undefined}
        />
      ) : (
        <div className={cn('transition-opacity', pending && 'opacity-60')} aria-busy={pending}>
          <Table label={t('Issues')} density="compact">
            <TableHeader>
              <TableRow>
                <TableHead sort={sortOf('severity')} onSort={() => sortBy('severity')}>{t('Severity')}</TableHead>
                <TableHead>{t('Issue')}</TableHead>
                <TableHead>{t('Category')}</TableHead>
                <TableHead sort={sortOf('path')} onSort={() => sortBy('path')}>{t('File')}</TableHead>
                <TableHead align="right" sort={sortOf('line')} onSort={() => sortBy('line')}>{t('Line')}</TableHead>
                <TableHead align="right" sort={sortOf('confidence')} onSort={() => sortBy('confidence')}>{t('Confidence')}</TableHead>
                <TableHead align="right" sort={sortOf('effort')} onSort={() => sortBy('effort')}>{t('Effort')}</TableHead>
                <TableHead>{t('Status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {issues.map((issue) => (
                <TableRow key={issue.id} interactive data-state={selected === issue.id ? 'selected' : undefined} onClick={() => open(issue.id)}>
                  <TableCell className="whitespace-nowrap"><SeverityBadge severity={issue.severity} /></TableCell>
                  <TableCell className="max-w-96 min-w-56">
                    <button type="button" onClick={(event) => { event.stopPropagation(); open(issue.id); }} className="focus-ring block max-w-full cursor-pointer rounded-xs text-left">
                      <span className="block truncate text-fg">{localizeIssueText(locale, issue.title)}</span>
                      <span className="block truncate font-mono text-caption text-fg-subtle">{issue.ruleId}</span>
                    </button>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-fg-muted">{t(CATEGORY_LABEL[issue.category])}</TableCell>
                  <TableCell><FilePath path={issue.filePath} className="max-w-64 text-caption" /></TableCell>
                  <TableCell align="right" className="font-mono text-caption">{issue.startLine}</TableCell>
                  <TableCell align="right">{issue.confidenceScore}%</TableCell>
                  <TableCell align="right" className="whitespace-nowrap">{f.formatEffort(issue.effortMinutes)}</TableCell>
                  <TableCell className="whitespace-nowrap"><IssueStatusBadge status={issue.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <IssueDrawer issueId={selected} canTriage={canTriage} onClose={() => open(null)} />
    </div>
  );
}
