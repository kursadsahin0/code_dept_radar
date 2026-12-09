'use client';

import { Info } from 'lucide-react';

import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { HALF_SCORE_DENSITY, MIN_SCORED_CODE_LINES, SCORE_MODEL_VERSION, SEVERITY_WEIGHTS } from '@/modules/dashboard/score';
import { useI18n } from '@/lib/i18n/client';

const WEIGHT_ROWS = [
  ['Critical', SEVERITY_WEIGHTS.CRITICAL],
  ['High', SEVERITY_WEIGHTS.HIGH],
  ['Medium', SEVERITY_WEIGHTS.MEDIUM],
  ['Low', SEVERITY_WEIGHTS.LOW],
  ['Info', SEVERITY_WEIGHTS.INFO],
] as const;

/** Explains how the Technical Debt Score is calculated. Numbers come from the same constants the server uses. */
export function ScoreMethod() {
  const { t } = useI18n();
  return (
    <Dialog>
      <DialogTrigger className="focus-ring inline-flex cursor-pointer items-center gap-1 rounded-xs text-caption text-accent-text hover:underline">
        <Info className="size-3.5" aria-hidden />
        {t('How it is calculated')}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Technical Debt Score')}</DialogTitle>
          <DialogDescription>
            {t('A 0–100 measure of detected technical debt relative to code size. 100 means no weighted debt was detected.')} {t('Model v{version}.', { version: SCORE_MODEL_VERSION })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4 text-label text-fg-muted">
          <ol className="flex list-decimal flex-col gap-2 pl-5">
            <li>
              {t('Take the unresolved issues (open, reopened or acknowledged) of the latest completed analysis of each project.')}
            </li>
            <li>
              {t('Multiply the confidence of each issue (0–100%) by its severity weight and add them up:')}
              <span className="mt-2 flex flex-wrap gap-1.5">
                {WEIGHT_ROWS.map(([label, weight]) => (
                  <span key={label} className="rounded-xs border border-border bg-surface-sunken px-1.5 py-0.5 text-caption">
                    {t(label)} <span className="numeric text-fg">×{weight}</span>
                  </span>
                ))}
              </span>
            </li>
            <li>{t('Divide by the analyzed lines of code in thousands to get weighted points per 1,000 lines.')}</li>
            <li>
              <span className="font-mono text-caption text-fg">{t('score = 100 ÷ (1 + points per 1,000 lines ÷ {half})', { half: HALF_SCORE_DENSITY })}</span>{' '}
              {t('Rounded. {half} points per 1,000 lines gives 50.', { half: HALF_SCORE_DENSITY })}
            </li>
          </ol>
          <p>
            {t('The organization score pools points and lines of code across projects, so larger projects weigh more. A project is left out while its latest analysis has fewer than {min} parsed code lines or could not parse most of its files. The score reflects debt detected by rules in the supported languages only; it is not a general code quality grade. Security findings are listed with the issues but not counted in the score.', { min: MIN_SCORED_CODE_LINES })}
          </p>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
