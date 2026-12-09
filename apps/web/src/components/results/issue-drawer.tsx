'use client';

import type { IssueStatus, Severity } from '@cdr/shared/domain';
import { canTransitionIssue } from '@cdr/shared/domain';
import { Ban, CircleCheck, CircleSlash, Eye, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition, type ReactNode } from 'react';

import { CATEGORY_LABEL, ISSUE_STATUS_LABEL, SEVERITY_META } from '@/components/analysis/meta';
import { SeverityBadge } from '@/components/analysis/severity';
import { IssueStatusBadge } from '@/components/analysis/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer';
import { Textarea } from '@/components/ui/input';
import { Skeleton, SkeletonText } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';
import { evidenceLabel, localizeIssueText } from '@/lib/i18n/issue-text';
import type { Serialized } from '@/lib/serialized';
import { updateIssueStatusAction } from '@/modules/issues/actions';
import type { IssueDetail } from '@/modules/issues/service';
import { CodeViewer, type IssueCodeData } from './code-viewer';

type Issue = Serialized<IssueDetail>;
type Load<T> = { state: 'loading' } | { state: 'error'; notFound: boolean } | { state: 'ready'; data: T };

const NETWORK_ERROR = 'Network error. Check your connection and try again.';
const DETECTION_LABEL: Record<string, string> = { AST: 'Syntax tree', AST_NAME: 'Syntax tree and names', TOKEN: 'Token comparison', COMMENT: 'Comments', HEURISTIC: 'Heuristic' };
const CERTAINTY_LABEL: Record<string, string> = { DEFINITE: 'Definite', POTENTIAL: 'Potential' };
const EVENT_LABEL: Record<string, string> = { DETECTED: 'Detected', REAPPEARED: 'Detected again', DISAPPEARED: 'No longer detected', STATUS_CHANGED: 'Status changed' };

const ACTIONS: { status: IssueStatus; label: string; icon: ReactNode; variant?: 'primary' }[] = [
  { status: 'ACKNOWLEDGED', label: 'Acknowledge', icon: <Eye /> },
  { status: 'RESOLVED', label: 'Mark resolved', icon: <CircleCheck />, variant: 'primary' },
  { status: 'WONT_FIX', label: "Won't fix", icon: <CircleSlash /> },
  { status: 'FALSE_POSITIVE', label: 'False positive', icon: <Ban /> },
  { status: 'OPEN', label: 'Reopen', icon: <RotateCcw /> },
];

async function getJson<T>(url: string, signal: AbortSignal): Promise<Load<T>> {
  try {
    const response = await fetch(url, { signal, headers: { accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) return { state: 'error', notFound: response.status === 404 || response.status === 403 };
    return { state: 'ready', data: (await response.json()) as T };
  } catch {
    return { state: 'error', notFound: false };
  }
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-caption font-medium tracking-wide text-fg-subtle uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-label text-fg">{children}</dd>
    </div>
  );
}

/** Evidence is data the engine measured. Values are shown as text; nothing here is interpreted as markup. */
function EvidenceValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-fg-subtle">—</span>;
  if (Array.isArray(value)) {
    return (
      <ul className="flex flex-col gap-0.5">
        {value.slice(0, 20).map((entry, index) => (
          <li key={index} className="font-mono text-caption break-all text-fg-muted">
            {typeof entry === 'object' && entry !== null
              ? Object.entries(entry as Record<string, unknown>)
                  .map(([key, item]) => `${key}: ${typeof item === 'object' ? JSON.stringify(item) : String(item)}`)
                  .join(' · ')
              : String(entry)}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === 'object') return <span className="font-mono text-caption break-all text-fg-muted">{JSON.stringify(value)}</span>;
  return <span className="numeric font-mono text-label break-all">{String(value)}</span>;
}


/**
 * Detail of one issue in a side panel (a bottom sheet on phones). The issue and its code are
 * loaded when the panel opens, not with the list.
 */
export function IssueDrawer({ issueId, canTriage, onClose }: { issueId: string | null; canTriage: boolean; onClose: () => void }) {
  // The last issue stays rendered while the panel slides out.
  const [shown, setShown] = useState(issueId);
  if (issueId && issueId !== shown) setShown(issueId);
  return (
    <Drawer open={issueId !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DrawerContent size="lg" aria-describedby={undefined} className="sm:max-w-3xl">
        {shown ? <IssuePanel key={shown} issueId={shown} canTriage={canTriage} /> : null}
      </DrawerContent>
    </Drawer>
  );
}

function IssuePanel({ issueId, canTriage }: { issueId: string; canTriage: boolean }) {
  const { t, f, locale } = useI18n();
  const router = useRouter();
  const [issue, setIssue] = useState<Load<Issue>>({ state: 'loading' });
  const [code, setCode] = useState<Load<IssueCodeData>>({ state: 'loading' });
  const [version, setVersion] = useState(0);
  const [codeVersion, setCodeVersion] = useState(0);
  const [note, setNote] = useState('');
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const controller = new AbortController();
    void getJson<Issue>(`/api/issues/${encodeURIComponent(issueId)}`, controller.signal).then((result) => {
      if (!controller.signal.aborted) setIssue(result);
    });
    return () => controller.abort();
  }, [issueId, version]);

  useEffect(() => {
    const controller = new AbortController();
    void getJson<IssueCodeData>(`/api/issues/${encodeURIComponent(issueId)}/code`, controller.signal).then((result) => {
      if (!controller.signal.aborted) setCode(result);
    });
    return () => controller.abort();
  }, [issueId, codeVersion]);

  const retryIssue = () => {
    setIssue({ state: 'loading' });
    setVersion((value) => value + 1);
  };
  const retryCode = () => {
    setCode({ state: 'loading' });
    setCodeVersion((value) => value + 1);
  };

  const change = useCallback(
    (status: IssueStatus) => {
      startTransition(async () => {
        try {
          const result = await updateIssueStatusAction(issueId, { status: status as 'OPEN', ...(note.trim() ? { note: note.trim() } : {}) });
          if (result.ok) {
            toast.success(result.message ?? t('Issue status updated.'));
            setNote('');
            // The panel keeps its content and reloads the issue with its new status and history.
            setVersion((value) => value + 1);
            router.refresh();
          } else toast.error(result.error);
        } catch {
          toast.error(t(NETWORK_ERROR));
        }
      });
    },
    [issueId, note, router, t],
  );

  const data = issue.state === 'ready' ? issue.data : null;
  const actions = data ? ACTIONS.filter((action) => canTransitionIssue(data.status, action.status)) : [];
  const evidence = data?.evidence && typeof data.evidence === 'object' && !Array.isArray(data.evidence) ? Object.entries(data.evidence as Record<string, unknown>) : [];

  return (
    <>
        <DrawerHeader>
          {data ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <SeverityBadge severity={data.severity} />
                <IssueStatusBadge status={data.status} />
                <Badge tone="outline" size="sm">{t(CATEGORY_LABEL[data.category])}</Badge>
              </div>
              <DrawerTitle className="break-words">{localizeIssueText(locale, data.title)}</DrawerTitle>
              <DrawerDescription className="font-mono text-caption">{data.ruleId}</DrawerDescription>
            </>
          ) : (
            <>
              <DrawerTitle>{issue.state === 'error' ? t('Issue unavailable') : t('Loading issue')}</DrawerTitle>
              {issue.state === 'loading' ? <Skeleton className="h-3 w-40" /> : null}
            </>
          )}
        </DrawerHeader>
        <DrawerBody className="flex flex-col gap-6">
          {issue.state === 'loading' ? (
            <div className="flex flex-col gap-4" aria-busy="true">
              <SkeletonText lines={3} />
              <Skeleton className="h-40 w-full" />
              <SkeletonText lines={4} />
            </div>
          ) : issue.state === 'error' ? (
            <div className="flex flex-col items-start gap-3 text-label text-fg-muted">
              <p>{issue.notFound ? t('This issue does not exist or you do not have access to it.') : t('The issue could not be loaded. Try again.')}</p>
              {issue.notFound ? null : <Button size="sm" onClick={retryIssue}>{t('Try again')}</Button>}
            </div>
          ) : data ? (
            <>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                <Fact label={t('Confidence')}>
                  <span className="numeric">{data.confidenceScore}%</span> <span className="text-caption text-fg-muted">· {t(CERTAINTY_LABEL[data.certainty] ?? data.certainty)}</span>
                </Fact>
                <Fact label={t('Estimated effort')}>
                  <span className="numeric">{f.formatEffort(data.estimatedEffortMinutes)}</span>
                </Fact>
                <Fact label={t('First detected')}>{f.formatDate(data.firstDetectedAt)}</Fact>
                <Fact label={t('Analysis')}>#{data.analysis.number}</Fact>
              </dl>

              <Section title={t('Description')}>
                <p className="text-body whitespace-pre-line text-fg-muted">{localizeIssueText(locale, data.description)}</p>
              </Section>

              <Section title={t('Code location')}>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                  <Fact label={t('Repository')}><span className="font-mono break-all">{data.analysis.repositoryFullName ?? '—'}</span></Fact>
                  <Fact label={t('File')}><span className="font-mono break-all">{data.filePath}</span></Fact>
                  <Fact label={t('Lines')}>
                    <span className="numeric font-mono">{data.endLine && data.endLine !== data.startLine ? `${data.startLine}–${data.endLine}` : data.startLine}</span>
                  </Fact>
                  <Fact label={t('Symbol')}><span className="font-mono break-all">{data.symbolName ?? '—'}</span></Fact>
                </dl>
                <CodeViewer code={code.state === 'ready' ? code.data : null} state={code.state} onRetry={retryCode} />
              </Section>

              {evidence.length > 0 ? (
                <Section title={t('Evidence')}>
                  <p className="text-caption text-fg-muted">{t('What the engine measured in this code.')}</p>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                    {evidence.map(([key, value]) => (
                      <div key={key} className="flex min-w-0 items-baseline justify-between gap-3 border-b border-border-subtle pb-1.5">
                        <dt className="shrink-0 text-label text-fg-muted">{evidenceLabel(locale, key)}</dt>
                        <dd className="min-w-0 text-right text-fg"><EvidenceValue value={value} /></dd>
                      </div>
                    ))}
                  </dl>
                </Section>
              ) : null}

              {data.remediation ? (
                <Section title={t('Remediation')}>
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-fg-muted">
                    {data.remediation.split('\n').map((line) => line.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean).map((line, index) => (
                      <li key={index}>{t(line)}</li>
                    ))}
                  </ul>
                  <p className="text-caption text-fg-subtle">{t('Guidance only. Code Debt Radar does not change your code.')}</p>
                </Section>
              ) : null}

              {data.rule ? (
                <Section title={t('Rule')}>
                  <p className="text-label text-fg">{t(data.rule.name)} <span className="font-mono text-caption text-fg-subtle">v{data.rule.detectedWithVersion ?? data.rule.version}</span></p>
                  <p className="text-body text-fg-muted">{t(data.rule.description)}</p>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                    <Fact label={t('Detection logic')}>{t(DETECTION_LABEL[data.rule.detection] ?? data.rule.detection)}</Fact>
                    <Fact label={t('Confidence methodology')}>
                      {data.rule.certainty === 'DEFINITE'
                        ? t('Measured directly from the syntax tree. Confidence falls only when the measurement is close to the threshold.')
                        : t('Inferred from patterns, so it can be wrong. Confidence reflects how much evidence was found.')}
                    </Fact>
                    <Fact label={t('Supported languages')}>{data.rule.languages.join(', ')}</Fact>
                    <Fact label={t('Severity range')}>
                      {t('{from} to {to}', { from: t(SEVERITY_META[data.rule.defaultSeverity].label), to: t(SEVERITY_META[data.rule.maxSeverity].label) })}
                      {data.rule.severityOverride ? <span className="text-caption text-fg-muted"> · {t('Project override: {severity}', { severity: t(SEVERITY_META[data.rule.severityOverride as Severity].label) })}</span> : null}
                    </Fact>
                  </dl>
                  {data.rule.thresholds.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-caption text-fg-muted">
                        {data.rule.thresholdsRecorded ? t('Thresholds used by this analysis') : t('Default thresholds. This analysis did not record the thresholds it used.')}
                      </p>
                      <ul className="flex flex-col gap-1">
                        {data.rule.thresholds.map((threshold) => (
                          <li key={threshold.key} className="flex items-baseline justify-between gap-3 text-label">
                            <span className="min-w-0 text-fg-muted">{t(threshold.description)}</span>
                            <span className="numeric shrink-0 font-mono text-fg">
                              {threshold.value} <span className="text-caption text-fg-subtle">{t(threshold.unit)}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {data.rule.detectedWithVersion !== null && data.rule.detectedWithVersion !== data.rule.version ? (
                    <p className="text-caption text-warning-text">{t('This rule has changed since this analysis (now v{version}). The description above is the current one.', { version: data.rule.version })}</p>
                  ) : null}
                </Section>
              ) : null}

              <Section title={t('History')}>
                {data.history.length === 0 ? (
                  <p className="text-label text-fg-muted">{t('No history recorded for this issue.')}</p>
                ) : (
                  <ol className="flex flex-col gap-2">
                    {data.history.map((event) => (
                      <li key={event.id} className="flex flex-col gap-0.5 border-l-2 border-border pl-3 text-label">
                        <span className="text-fg">
                          {event.type === 'STATUS_CHANGED' && event.fromStatus && event.toStatus
                            ? t('{from} → {to}', { from: t(ISSUE_STATUS_LABEL[event.fromStatus]), to: t(ISSUE_STATUS_LABEL[event.toStatus]) })
                            : t(EVENT_LABEL[event.type] ?? event.type)}
                        </span>
                        <span className="text-caption text-fg-muted">
                          {f.formatDateTime(event.createdAt)}
                          {event.actor ? ` · ${event.actor.name}` : ''}
                          {event.analysis ? ` · ${t('Analysis #{number}', { number: event.analysis.number })}` : ''}
                        </span>
                        {event.note ? <span className="text-caption break-words text-fg-muted">“{event.note}”</span> : null}
                      </li>
                    ))}
                  </ol>
                )}
              </Section>
            </>
          ) : null}
        </DrawerBody>
        {data ? (
          <DrawerFooter className="flex-col items-stretch sm:flex-col sm:justify-start">
            {!data.current ? (
              <p className="text-caption text-fg-muted">{t('This issue belongs to an older analysis. Its status can only be changed on the latest analysis.')}</p>
            ) : !canTriage ? (
              <p className="text-caption text-fg-muted">{t('You do not have permission to change the status of issues.')}</p>
            ) : (
              <>
                <Textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={1} placeholder={t('Optional note for the history')} aria-label={t('Note')} className="min-h-9" />
                <div className="flex flex-wrap gap-2">
                  {actions.map((action) => (
                    <Button key={action.status} size="sm" variant={action.variant ?? 'secondary'} disabled={pending} onClick={() => change(action.status)}>
                      {action.icon} {t(action.label)}
                    </Button>
                  ))}
                </div>
                <p className="text-caption text-fg-subtle">{t('Changing the status does not change the code. The next analysis checks whether the issue is still detected.')}</p>
              </>
            )}
          </DrawerFooter>
        ) : null}
    </>
  );
}
