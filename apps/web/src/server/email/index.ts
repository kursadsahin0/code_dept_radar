import 'server-only';

import { createTransport } from 'nodemailer';

import { serverEnv } from '../env';

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  /** Link the email exists to deliver (verification, reset, invitation). Logged in development when not delivered. */
  actionUrl?: string | undefined;
};

export type EmailResult =
  | { delivered: true }
  | { delivered: false; reason: 'not_configured' | 'provider_error' };

/** True only when a real provider is configured. The UI uses this to tell users when emails are not sent. */
export function isEmailDeliveryConfigured(): boolean {
  return serverEnv().emailDeliveryConfigured;
}

/**
 * Sends a transactional email through Resend's HTTP API.
 * Without RESEND_API_KEY/EMAIL_FROM nothing is sent and `{ delivered: false }` is returned —
 * callers must not claim delivery. In development only, the action link is printed to the server
 * log with an explicit NOT DELIVERED marker so local flows can be completed.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const env = serverEnv();

  if (!env.emailDeliveryConfigured || !env.EMAIL_FROM || !(env.RESEND_API_KEY || env.SMTP_URL)) {
    if (env.NODE_ENV === 'development') {
      console.warn(
        `[email] NOT DELIVERED (no email provider configured) — "${message.subject}"` +
          (message.actionUrl ? `\n[email] Development link: ${message.actionUrl}` : ''),
      );
    }
    return { delivered: false, reason: 'not_configured' };
  }

  if (env.SMTP_URL) return sendBySmtp(env.SMTP_URL, env.EMAIL_FROM, message);

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error(`[email] provider rejected message: HTTP ${res.status}`);
      return { delivered: false, reason: 'provider_error' };
    }
    return { delivered: true };
  } catch (error) {
    console.error(`[email] provider request failed: ${error instanceof Error ? error.name : 'unknown'}`);
    return { delivered: false, reason: 'provider_error' };
  }
}

/** SMTP delivery (local catchers such as Mailpit, or a relay). Credentials stay in SMTP_URL. */
async function sendBySmtp(url: string, from: string, message: EmailMessage): Promise<EmailResult> {
  try {
    const transport = createTransport(url);
    await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
    transport.close();
    return { delivered: true };
  } catch (error) {
    console.error(`[email] SMTP delivery failed: ${error instanceof Error ? error.name : 'unknown'}`);
    return { delivered: false, reason: 'provider_error' };
  }
}
