'use client';

import type { IssueCategory, Severity } from '@cdr/shared/domain';
import { SEVERITIES } from '@cdr/shared/domain';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';

import { CATEGORY_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { SeverityBadge } from '@/components/analysis/severity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { updateRuleConfigurationAction } from '@/modules/debt/actions';

export type RuleSettingsRule = {
  id: string;
  version: number;
  name: string;
  description: string;
  category: IssueCategory;
  languages: string[];
  detection: string;
  certainty: string;
  defaultSeverity: Severity;
  maxSeverity: Severity;
  enabled: boolean;
  severityOverride: Severity | null;
  thresholds: { key: string; value: number; default: number; min: number; max: number; unit: string; description: string }[];
  customized: boolean;
};

const DEFAULT = '__default';
const NETWORK_ERROR = 'Network error. Check your connection and try again.';

/** One rule with its settings for this project. Read-only for users who cannot manage rules. */
export function RuleSettings({ projectId, rule, canManage }: { projectId: string; rule: RuleSettingsRule; canManage: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  const [enabled, setEnabled] = useState(rule.enabled);
  const [severity, setSeverity] = useState<Severity | null>(rule.severityOverride);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(rule.thresholds.map((threshold) => [threshold.key, String(threshold.value)])));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const invalid = rule.thresholds.filter((threshold) => {
    const value = Number(values[threshold.key]);
    return !/^\d+$/.test(values[threshold.key] ?? '') || value < threshold.min || value > threshold.max;
  });
  const dirty = enabled !== rule.enabled || severity !== rule.severityOverride || rule.thresholds.some((threshold) => values[threshold.key] !== String(threshold.value));

  const save = (input: Parameters<typeof updateRuleConfigurationAction>[1], reset = false) => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await updateRuleConfigurationAction(projectId, input);
        if (result.ok) {
          toast.success(result.message ?? t('Rule settings saved. They apply from the next analysis.'));
          if (reset) {
            setEnabled(true);
            setSeverity(null);
            setValues(Object.fromEntries(rule.thresholds.map((threshold) => [threshold.key, String(threshold.default)])));
          }
          router.refresh();
        } else setError(result.fieldErrors?.thresholds ?? result.error);
      } catch {
        setError(t(NETWORK_ERROR));
      }
    });
  };

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-subheading text-fg">{t(rule.name)}</h3>
            <Badge tone="outline" size="sm">{t(CATEGORY_LABEL[rule.category])}</Badge>
            {rule.customized ? <Badge tone="accent" size="sm">{t('Customized')}</Badge> : null}
            {enabled ? null : <Badge tone="warning" size="sm">{t('Disabled')}</Badge>}
          </div>
          <p className="font-mono text-caption text-fg-subtle">
            {rule.id} · v{rule.version}
          </p>
          <p className="max-w-3xl text-body text-fg-muted">{t(rule.description)}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-fg-muted">
            <span className="flex items-center gap-1.5">
              {t('Default severity')} <SeverityBadge severity={rule.defaultSeverity} />
            </span>
            <span>{t('Languages: {languages}', { languages: rule.languages.join(', ') })}</span>
          </p>
        </div>
        <label htmlFor={`${id}-enabled`} className="flex shrink-0 items-center gap-2 text-label text-fg-muted">
          {t('Enabled')}
          <Switch id={`${id}-enabled`} checked={enabled} onCheckedChange={setEnabled} disabled={!canManage || pending} />
        </label>
      </div>

      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {rule.thresholds.map((threshold) => {
          const bad = invalid.some((entry) => entry.key === threshold.key);
          return (
            <label key={threshold.key} htmlFor={`${id}-${threshold.key}`} className="flex flex-col gap-1">
              <span className="text-caption text-fg-muted">{t(threshold.description)}</span>
              <span className="flex items-center gap-2">
                <Input
                  id={`${id}-${threshold.key}`}
                  value={values[threshold.key] ?? ''}
                  onChange={(event) => setValues((current) => ({ ...current, [threshold.key]: event.target.value.replace(/\D/g, '').slice(0, 7) }))}
                  inputMode="numeric"
                  disabled={!canManage || pending}
                  aria-invalid={bad || undefined}
                  className="numeric h-(--control-sm) w-24 text-label"
                />
                <span className="text-caption text-fg-subtle">{t(threshold.unit)}</span>
              </span>
              <span className={bad ? 'text-caption text-danger-text' : 'text-caption text-fg-subtle'}>
                {t('Default {value} · allowed {min}–{max}', { value: threshold.default, min: threshold.min, max: threshold.max })}
              </span>
            </label>
          );
        })}
        <div className="flex flex-col gap-1">
          <span className="text-caption text-fg-muted" id={`${id}-severity`}>{t('Severity')}</span>
          <Select value={severity ?? DEFAULT} onValueChange={(next) => setSeverity(next === DEFAULT ? null : (next as Severity))} disabled={!canManage || pending}>
            <SelectTrigger size="sm" aria-labelledby={`${id}-severity`} className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>{t('Decided by the rule')}</SelectItem>
              {[...SEVERITIES].reverse().map((level) => (
                <SelectItem key={level} value={level}>
                  {t('Always {severity}', { severity: t(SEVERITY_META[level].label) })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-caption text-fg-subtle">{t('By default the rule rates each finding from its measurement.')}</span>
        </div>
      </div>

      {error ? <p role="alert" className="text-label text-danger-text">{error}</p> : null}
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            loading={pending}
            disabled={!dirty || invalid.length > 0}
            onClick={() => save({ ruleId: rule.id, enabled, severityOverride: severity, thresholds: Object.fromEntries(rule.thresholds.map((threshold) => [threshold.key, Number(values[threshold.key])])) })}
          >
            {t('Save rule')}
          </Button>
          {rule.customized ? (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => save({ ruleId: rule.id, enabled: true, severityOverride: null, thresholds: null }, true)}>
              {t('Restore defaults')}
            </Button>
          ) : null}
          <span className="text-caption text-fg-subtle">{t('Applies from the next analysis. Past analyses are not changed.')}</span>
        </div>
      ) : null}
    </Card>
  );
}
