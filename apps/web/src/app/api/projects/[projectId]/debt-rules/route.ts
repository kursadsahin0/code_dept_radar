import { ruleConfigurationSchema } from '@/modules/debt/schemas';
import { listRuleConfiguration, updateRuleConfiguration } from '@/modules/debt/service';
import { apiRoute, routeId } from '@/server/api';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ projectId: string }> };

/** Every debt rule with the project's effective settings. */
export async function GET(request: Request, { params }: Context) {
  const { projectId } = await params;
  return apiRoute(request, (tenant) => listRuleConfiguration(tenant, routeId(projectId)));
}

/** Changes one rule: { ruleId, enabled?, thresholds?, severityOverride? }. Owners and admins only. */
export async function PATCH(request: Request, { params }: Context) {
  const { projectId } = await params;
  return apiRoute(request, (tenant, body) => updateRuleConfiguration(tenant, routeId(projectId), ruleConfigurationSchema.parse(body)), { mutation: true });
}
