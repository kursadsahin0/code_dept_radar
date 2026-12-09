import { isLanguageId, LANGUAGES } from '@cdr/analysis-engine/vocabulary';
import { ISSUE_CATEGORIES, SEVERITIES } from '@cdr/shared/domain';

import { IssueExplorer, type ExplorerFilters } from '@/components/results/issue-explorer';
import { LinkPager } from '@/components/results/link-pager';
import { getI18n } from '@/lib/i18n/server';
import type { AnalysisOverview } from '@/modules/analysis/results';
import { ISSUE_KINDS, ISSUE_SORTS, ISSUE_STATES, ISSUES_PAGE_SIZE } from '@/modules/issues/schemas';
import { listIssues } from '@/modules/issues/service';
import type { TenantContext } from '@/server/authz/context';
import { can } from '@/server/authz/permissions';
import { hrefWith, oneOf, pageOf, percent, text, type Query } from './query';

/** Issue Explorer: one server-rendered page of issues for the filters in the URL. */
export async function IssuesTab({ tenant, analysisId, base, query, overview }: { tenant: TenantContext; analysisId: string; base: string; query: Query; overview: AnalysisOverview }) {
  const { t } = await getI18n();
  const severity = oneOf(SEVERITIES, text(query, 'severity'));
  const category = oneOf(ISSUE_CATEGORIES, text(query, 'category'));
  const state = oneOf(ISSUE_STATES, text(query, 'status'));
  const kind = oneOf(ISSUE_KINDS, text(query, 'kind'));
  const filters: ExplorerFilters = {
    kind,
    q: text(query, 'q', 200),
    severity,
    category,
    status: state,
    language: /^[a-z0-9-]{1,40}$/.test(text(query, 'language')) ? text(query, 'language') : '',
    rule: text(query, 'rule', 100),
    path: text(query, 'path'),
    cmin: percent(text(query, 'cmin')),
    cmax: percent(text(query, 'cmax')),
  };
  const sort = oneOf(ISSUE_SORTS, text(query, 'sort')) || 'severity';
  const direction = oneOf(['asc', 'desc'] as const, text(query, 'dir'));

  const list = await listIssues(tenant, analysisId, {
    page: pageOf(query),
    pageSize: ISSUES_PAGE_SIZE,
    sort,
    ...(direction ? { direction } : {}),
    ...(filters.q ? { q: filters.q } : {}),
    ...(severity ? { severity } : {}),
    ...(category ? { category } : {}),
    ...(kind ? { kind } : {}),
    ...(state ? { state } : {}),
    ...(filters.language ? { language: filters.language } : {}),
    ...(filters.rule ? { ruleId: filters.rule } : {}),
    ...(filters.path ? { path: filters.path } : {}),
    ...(filters.cmin ? { minConfidence: Number(filters.cmin) } : {}),
    ...(filters.cmax ? { maxConfidence: Number(filters.cmax) } : {}),
  });

  const params = { tab: 'issues', ...filters, sort: sort === 'severity' ? '' : sort, dir: direction };
  return (
    <div className="flex flex-col gap-3">
      <IssueExplorer
        issues={list.items.map((issue) => ({ id: issue.id, ruleId: issue.ruleId, category: issue.category, severity: issue.severity, confidenceScore: issue.confidenceScore, status: issue.status, title: issue.title, filePath: issue.filePath, startLine: issue.startLine, endLine: issue.endLine, effortMinutes: issue.effortMinutes }))}
        filters={filters}
        sort={list.sort}
        direction={list.direction}
        total={list.total}
        unfilteredTotal={overview.statuses.detected}
        rules={overview.facets.rules}
        kinds={overview.facets.kinds}
        languages={overview.facets.languages.map((entry) => ({ language: entry.language, label: isLanguageId(entry.language) ? LANGUAGES[entry.language].label : entry.language }))}
        canTriage={can(tenant.role, 'issue:triage')}
      />
      <LinkPager page={list.page} pageCount={list.pageCount} pageSize={list.pageSize} total={list.total} shown={list.items.length} label={t('Issue pages')} hrefOf={(page) => hrefWith(base, { ...params, page: page > 1 ? page : '' })} />
    </div>
  );
}
