'use client';

import { CircleAlert, CircleCheck, Eye, EyeOff, Info } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';

import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n/client';

/** Password field with a working show/hide toggle. */
export function PasswordInput(props: Omit<ComponentProps<typeof Input>, 'type' | 'trailing'>) {
  const [visible, setVisible] = useState(false);
  const { t } = useI18n();
  return (
    <Input
      {...props}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? t('Hide password') : t('Show password')}
          aria-pressed={visible}
          className="focus-ring flex size-7 items-center justify-center rounded-sm text-fg-subtle hover:text-fg"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      }
    />
  );
}

const TONE = {
  danger: { icon: CircleAlert, className: 'border-danger/30 bg-danger-subtle text-danger-text', role: 'alert' },
  success: { icon: CircleCheck, className: 'border-success/30 bg-success-subtle text-success-text', role: 'status' },
  warning: { icon: Info, className: 'border-warning/30 bg-warning-subtle text-warning-text', role: 'status' },
  info: { icon: Info, className: 'border-border bg-surface-elevated text-fg', role: 'status' },
} as const;

/** Inline message for form-level outcomes (auth errors, success, configuration notices). */
export function FormAlert({ tone, title, children, className }: { tone: keyof typeof TONE; title?: string; children?: ReactNode; className?: string }) {
  const { icon: Icon, className: toneClass, role } = TONE[tone];
  return (
    <div role={role} className={cn('flex gap-2.5 rounded-md border px-3.5 py-3 text-label', toneClass, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className={cn('font-normal', title ? 'mt-0.5 text-fg-muted' : '')}>{children}</div> : null}
      </div>
    </div>
  );
}
