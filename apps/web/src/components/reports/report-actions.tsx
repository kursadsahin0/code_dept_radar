'use client';

import { Download, Eye, RotateCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { useI18n } from '@/lib/i18n/client';

export type ReportActionTarget = { id: string; projectId: string; title: string; downloadable: boolean; canRetry: boolean; canDelete: boolean };

async function messageOf(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string };
    return body.message ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Downloads through the authenticated route. The file is fetched first, so an expired or missing
 * file shows a message instead of a broken download, and the button shows that it is working.
 */
export function DownloadButton({ report, size = 'sm', variant = 'secondary', label = true }: { report: Pick<ReportActionTarget, 'id' | 'downloadable'>; size?: 'xs' | 'sm' | 'md'; variant?: 'primary' | 'secondary' | 'ghost'; label?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    setDownloading(true);
    try {
      const response = await fetch(`/api/reports/${report.id}/download`, { cache: 'no-store' });
      if (!response.ok) {
        toast.error(t(await messageOf(response, 'The report could not be downloaded.')));
        if (response.status === 410) router.refresh();
        return;
      }
      const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'report';
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error(t('The report could not be downloaded.'));
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Button size={size} variant={variant} onClick={download} disabled={!report.downloadable} loading={downloading} aria-label={label ? undefined : t('Download')} title={report.downloadable ? undefined : t('Available when the report is completed')}>
      <Download aria-hidden />
      {label ? (downloading ? t('Downloading…') : t('Download')) : null}
    </Button>
  );
}

export function RetryButton({ report, size = 'sm', onDone }: { report: Pick<ReportActionTarget, 'id' | 'canRetry'>; size?: 'xs' | 'sm' | 'md'; onDone?: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!report.canRetry) return null;
  const retry = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/reports/${report.id}/retry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!response.ok) toast.error(t(await messageOf(response, 'The report could not be queued again.')));
      else {
        toast.success(t('Report queued again'));
        onDone?.();
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size={size} variant="secondary" onClick={retry} loading={busy}>
      <RotateCw aria-hidden />
      {t('Retry')}
    </Button>
  );
}

export function DeleteButton({ report, size = 'sm', label = true, afterDelete }: { report: Pick<ReportActionTarget, 'id' | 'title' | 'canDelete'>; size?: 'xs' | 'sm' | 'md'; label?: boolean; afterDelete?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!report.canDelete) return null;
  const remove = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/reports/${report.id}`, { method: 'DELETE' });
      if (!response.ok) {
        toast.error(t(await messageOf(response, 'The report could not be deleted.')));
        return;
      }
      toast.success(t('Report deleted'));
      setOpen(false);
      if (afterDelete) router.push(afterDelete);
      else router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size={size} variant="ghost" onClick={() => setOpen(true)} aria-label={label ? undefined : t('Delete')}>
        <Trash2 aria-hidden />
        {label ? t('Delete') : null}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('Delete this report?')}</DialogTitle>
            <DialogDescription>{t('“{title}” and its file are deleted permanently. The analyses it was made from are not affected.', { title: report.title })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">{t('Cancel')}</Button>
            </DialogClose>
            <Button variant="danger" onClick={remove} loading={busy}>
              {t('Delete report')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ViewLink({ report }: { report: Pick<ReportActionTarget, 'id' | 'projectId'> }) {
  const { t } = useI18n();
  return (
    <Button asChild size="sm" variant="ghost">
      <Link href={`/projects/${report.projectId}/reports/${report.id}`}>
        <Eye aria-hidden />
        {t('View')}
      </Link>
    </Button>
  );
}
