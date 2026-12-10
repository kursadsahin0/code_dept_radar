'use client';

import { CircleAlert, CircleCheck, Info, Send } from 'lucide-react';
import { startTransition, useActionState, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  CONTACT_TOPICS,
  contactSchema,
  fieldErrors,
  type ContactFieldErrors,
  type ContactState,
  type ContactTopic,
} from '@/lib/contact-schema';
import { cn } from '@/lib/utils';
import { submitContact } from './actions';
import { useI18n } from '@/lib/i18n/client';
import { rich } from '@/lib/i18n/rich';

type Values = { name: string; email: string; subject: ContactTopic | ''; message: string };

function Notice({ tone, title, children }: { tone: 'success' | 'warning' | 'danger'; title: string; children: ReactNode }) {
  const Icon = tone === 'success' ? CircleCheck : tone === 'warning' ? Info : CircleAlert;
  return (
    <div
      role={tone === 'success' ? 'status' : 'alert'}
      className={cn(
        'flex gap-3 rounded-lg border px-4 py-3',
        tone === 'success' && 'border-success/30 bg-success-subtle text-success-text',
        tone === 'warning' && 'border-warning/30 bg-warning-subtle text-warning-text',
        tone === 'danger' && 'border-danger/30 bg-danger-subtle text-danger-text',
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="text-label">{title}</p>
        <p className="mt-0.5 text-label font-normal text-fg-muted">{children}</p>
      </div>
    </div>
  );
}

export function ContactForm({ initialSubject }: { initialSubject: ContactTopic | '' }) {
  const { t } = useI18n();
  const [values, setValues] = useState<Values>({ name: '', email: '', subject: initialSubject, message: '' });
  const [state, formAction, pending] = useActionState<ContactState, FormData>(async (prev, data) => {
    const result = await submitContact(prev, data);
    // Clear the form only after a confirmed delivery; otherwise keep the user's text.
    if (result.status === 'sent') setValues({ name: '', email: '', subject: '', message: '' });
    return result;
  }, { status: 'idle' });
  const [clientErrors, setClientErrors] = useState<ContactFieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const rawErrors = state.status === 'invalid' ? { ...state.errors, ...clientErrors } : clientErrors;
  const errors: ContactFieldErrors = Object.fromEntries(Object.entries(rawErrors).map(([key, message]) => [key, t(message)]));

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (clientErrors[key]) {
      setClientErrors((prev) => {
        const next = { ...prev };
        delete next[key as keyof ContactFieldErrors];
        return next;
      });
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = contactSchema.safeParse(values);
    if (!parsed.success) {
      const next = fieldErrors(parsed.error);
      setClientErrors(next);
      // Move focus to the first invalid control once errors have rendered.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setClientErrors({});
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5" aria-describedby="contact-status">
      <div id="contact-status" aria-live="polite">
        {state.status === 'sent' ? (
          <Notice tone="success" title={t('Message sent')}>
            {t('Thanks for getting in touch. Your message was delivered.')}
          </Notice>
        ) : null}
        {state.status === 'unavailable' ? (
          <Notice tone="warning" title={t('Your message was not sent')}>
            {t('Message delivery is not connected on this deployment yet, so nothing was transmitted. Your text is still in the form.')}
          </Notice>
        ) : null}
        {state.status === 'limited' ? (
          <Notice tone="warning" title={t('Too many messages')}>
            {t('You sent several messages a short time ago. Your text is still in the form — please try again in a few minutes.')}
          </Notice>
        ) : null}
        {state.status === 'failed' ? (
          <Notice tone="danger" title={t('Your message could not be delivered')}>
            {t('Something went wrong on our side and the message was not sent. Your text is still in the form — please try again later.')}
          </Notice>
        ) : null}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t('Name')} required error={errors.name}>
          {(control) => (
            <Input {...control} name="name" autoComplete="name" value={values.name} onChange={(e) => set('name', e.target.value)} maxLength={100} />
          )}
        </Field>
        <Field label={t('Email')} required error={errors.email}>
          {(control) => (
            <Input
              {...control}
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={values.email}
              onChange={(e) => set('email', e.target.value)}
              maxLength={254}
            />
          )}
        </Field>
      </div>

      <Field label={t('Subject')} required error={errors.subject}>
        {(control) => (
          <Select name="subject" value={values.subject} onValueChange={(v) => set('subject', v as ContactTopic)}>
            <SelectTrigger {...control} className="w-full">
              <SelectValue placeholder={t('Choose a subject')} />
            </SelectTrigger>
            <SelectContent>
              {CONTACT_TOPICS.map((topic) => (
                <SelectItem key={topic.value} value={topic.value}>
                  {t(topic.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>

      <Field label={t('Message')} required error={errors.message} description={t('At least 20 characters. Please do not include passwords, tokens or source code.')}>
        {(control) => (
          <Textarea {...control} name="message" rows={6} value={values.message} onChange={(e) => set('message', e.target.value)} maxLength={5000} className="min-h-36" />
        )}
      </Field>

      {/* Honeypot — hidden from people and assistive tech. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          {t('Leave this field empty')}
          <input type="text" name="company_website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      <div className="flex flex-col-reverse items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-caption text-fg-subtle">
          {rich(t('We only use your details to reply. See the <link>privacy policy</link>.'), {
            link: (text) => (
              <a href="/privacy" className="focus-ring rounded-xs text-accent-text underline-offset-4 hover:underline">
                {text}
              </a>
            ),
          })}
        </p>
        <Button type="submit" variant="primary" size="lg" loading={pending}>
          <Send /> {t('Send message')}
        </Button>
      </div>
    </form>
  );
}
