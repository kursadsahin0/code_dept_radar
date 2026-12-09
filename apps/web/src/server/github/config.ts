import 'server-only';

import { serverEnv } from '../env';

export type GitHubAppConfig = {
  appId: string;
  slug: string;
  clientId: string;
  clientSecret: string;
  /** PEM private key used to sign app JWTs. Never leaves the server. */
  privateKey: string;
  webhookSecret: string | undefined;
};

/** Accepts a PEM with real or escaped (`\n`) line breaks, or the whole PEM base64-encoded. */
function normalizePrivateKey(value: string): string {
  const unescaped = value.replace(/\\n/g, '\n').trim();
  if (unescaped.startsWith('-----BEGIN')) return unescaped;
  const decoded = Buffer.from(unescaped, 'base64').toString('utf8').trim();
  return decoded.startsWith('-----BEGIN') ? decoded : unescaped;
}

/** The GitHub App settings, or null when the integration is not configured on this deployment. */
export function githubConfig(): GitHubAppConfig | null {
  const env = serverEnv();
  if (!env.githubAppConfigured) return null;
  return {
    appId: env.GITHUB_APP_ID!,
    slug: env.GITHUB_APP_SLUG!,
    clientId: env.GITHUB_APP_CLIENT_ID!,
    clientSecret: env.GITHUB_APP_CLIENT_SECRET!,
    privateKey: normalizePrivateKey(env.GITHUB_APP_PRIVATE_KEY!),
    webhookSecret: env.GITHUB_WEBHOOK_SECRET,
  };
}

export const isGitHubConfigured = () => githubConfig() !== null;

/** Callback URL registered on the GitHub App ("Callback URL" with OAuth during installation enabled). */
export const githubCallbackUrl = () => `${serverEnv().APP_URL.replace(/\/+$/, '')}/api/integrations/github/callback`;
export const githubWebhookUrl = () => `${serverEnv().APP_URL.replace(/\/+$/, '')}/api/webhooks/github`;
