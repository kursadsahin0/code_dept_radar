import { NextResponse, type NextRequest } from 'next/server';

import { completeGitHubConnect } from '@/modules/github/service';
import { getAppContext, getSession } from '@/server/auth/session';
import { serverEnv } from '@/server/env';
import { AppError } from '@/server/errors';
import { GITHUB_STATE_COOKIE, verifyConnectState } from '@/server/github/state';

export const dynamic = 'force-dynamic';

/** Outcome shown on /settings/integrations (see `CALLBACK_NOTICE` there). Never carries GitHub data. */
type Outcome = 'connected' | 'requested' | 'cancelled' | 'state' | 'invalid' | 'forbidden' | 'conflict' | 'unavailable' | 'error';

/**
 * GitHub redirects here after the app is installed or authorized. Nothing is trusted from the
 * query string until the `state` matches the signed cookie set when this user started the flow,
 * for this organization, in this browser. The cookie is cleared on every outcome (single use).
 */
export async function GET(request: NextRequest) {
  // Redirect to the configured origin, never to one derived from request headers.
  const origin = serverEnv().APP_URL.replace(/\/+$/, '');
  const finish = (outcome: Outcome) => {
    const response = NextResponse.redirect(`${origin}/settings/integrations?github=${outcome}`, 303);
    response.cookies.set(GITHUB_STATE_COOKIE, '', { path: '/api/integrations/github', maxAge: 0, httpOnly: true, sameSite: 'lax' });
    return response;
  };

  if (!(await getSession())) return NextResponse.redirect(`${origin}/sign-in?next=${encodeURIComponent('/settings/integrations')}`, 303);

  const params = request.nextUrl.searchParams;
  const check = verifyConnectState(params.get('state'), request.cookies.get(GITHUB_STATE_COOKIE)?.value);
  if (!check.ok) return finish('state');

  const ctx = await getAppContext();
  // The flow must end for the same user and organization that started it.
  if (check.userId !== ctx.user.id || check.organizationId !== ctx.organization.id) return finish('state');

  if (params.get('error')) return finish('cancelled');
  const installationId = params.get('installation_id');
  // An organization member asked an owner to approve the installation: there is nothing to link yet.
  if (!installationId && params.get('setup_action') === 'request') return finish('requested');
  const code = params.get('code');
  if (!installationId || !/^\d{1,20}$/.test(installationId) || !code || code.length > 200) return finish('invalid');

  try {
    await completeGitHubConnect(ctx.tenant, { installationId, code });
    return finish('connected');
  } catch (error) {
    if (error instanceof AppError) {
      if (error.code === 'FORBIDDEN') return finish('forbidden');
      if (error.code === 'CONFLICT') return finish('conflict');
      if (error.code === 'UNAVAILABLE') return finish('unavailable');
      return finish('error');
    }
    console.error('[github] callback failed', error instanceof Error ? error.name : 'unknown error');
    return finish('error');
  }
}
