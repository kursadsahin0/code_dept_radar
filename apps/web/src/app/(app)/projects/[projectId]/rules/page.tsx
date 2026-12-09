import { isLanguageId, LANGUAGES } from '@cdr/analysis-engine/vocabulary';
import { ISSUE_CATEGORIES, SEVERITIES } from '@cdr/shared/domain';
import { SearchX } from 'lucide-react';
import Link from 'next/link';

import { CATEGORY_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { FormAlert } from '@/components/auth/form-parts';
import { RuleSettings } from '@/components/results/rule-settings';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/state';
import { getI18n } from '@/lib/i18n/server';
import { listRuleConfiguration } from '@/modules/debt/service';
import { can } from '@/server/authz/permissions';
import { hrefWith, oneOf, text } from '../analyses/[analysisId]/query';
import { loadProject } from '../load';

export const metadata = { title: 'Rules' };

/** Debt rules of a project: what each rule detects, and its settings for the next analyses. */
export default async function ProjectRulesPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { projectId } = await params;
  const query = await searchParams;
  const { ctx, project } = await loadProject(projectId);
  const { t } = await getI18n();
  const rules = await listRuleConfiguration(ctx.tenant, project.id);
  const canManage = can(ctx.tenant.role, 'debt-rules:manage') && !project.archivedAt;

  const category = oneOf(ISSUE_CATEGORIES, text(query, 'category'));
  const severity = oneOf(SEVERITIES, text(query, 'severity'));
  const search = text(query, 'rule', 100).toLowerCase();
  const shown = rules.filter((rule) => (!category || rule.category === category) && (!severity || (rule.severityOverride ?? rule.defaultSeverity) === severity) && (!search || rule.id.toLowerCase().includes(search) || rule.name.toLowerCase().includes(search)));
  const base = `/projects/${project.id}/rules`;
  const categories = ISSUE_CATEGORIES.filter((id) => rules.some((rule) => rule.category === id));
  const filtered = Boolean(category || severity || search);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-heading text-fg">{t('Rules')}</h2>
        <p className="max-w-3xl text-body text-fg-muted">
          {t('The rules the debt engine runs on this project. The default thresholds are a starting configuration, not universal standards. Changes apply from the next analysis; analyses that already ran keep their results.')}
        </p>
      </div>
      {canManage ? null : (
        <FormAlert tone="info">{project.archivedAt ? t('This project is archived, so its rules cannot be changed.') : t('Only owners and admins of the organization can change rule settings. You can read them.')}</FormAlert>
      )}

      <form method="get" action={base} role="search" aria-label={t('Filter rules')} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="flex flex-col gap-1 text-caption text-fg-muted">
          {t('Rule ID or name')}
          <input name="rule" defaultValue={text(query, 'rule', 100)} maxLength={100} spellCheck={false} className="focus-ring h-(--control-sm) rounded-md border border-border bg-surface px-2.5 font-mono text-label text-fg sm:w-64" />
        </label>
        <label className="flex flex-col gap-1 text-caption text-fg-muted">
          {t('Category')}
          <select name="category" defaultValue={category} className="focus-ring h-(--control-sm) rounded-md border border-border bg-surface px-2 text-label text-fg">
            <option value="">{t('All categories')}</option>
            {categories.map((id) => (
              <option key={id} value={id}>{t(CATEGORY_LABEL[id])}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-caption text-fg-muted">
          {t('Severity')}
          <select name="severity" defaultValue={severity} className="focus-ring h-(--control-sm) rounded-md border border-border bg-surface px-2 text-label text-fg">
            <option value="">{t('All severities')}</option>
            {[...SEVERITIES].reverse().map((id) => (
              <option key={id} value={id}>{t(SEVERITY_META[id].label)}</option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm">{t('Apply filters')}</Button>
        {filtered ? (
          <Button asChild size="sm" variant="ghost">
            <Link href={hrefWith(base, {})}>{t('Clear filters')}</Link>
          </Button>
        ) : null}
      </form>

      {shown.length === 0 ? (
        <EmptyState icon={<SearchX />} title={t('No rules match these filters')} description={t('Change or clear the filters to see the other rules.')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((rule) => (
            <li key={rule.id}>
              <RuleSettings
                projectId={project.id}
                canManage={canManage}
                rule={{
                  id: rule.id,
                  version: rule.version,
                  name: rule.name,
                  description: rule.description,
                  category: rule.category,
                  languages: rule.languages.map((id) => (isLanguageId(id) ? LANGUAGES[id].label : id)),
                  detection: rule.detection,
                  certainty: rule.certainty,
                  defaultSeverity: rule.defaultSeverity,
                  maxSeverity: rule.maxSeverity,
                  enabled: rule.enabled,
                  severityOverride: rule.severityOverride,
                  thresholds: rule.thresholds,
                  customized: rule.customized,
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
