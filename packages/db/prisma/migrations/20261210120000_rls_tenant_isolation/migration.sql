-- Row-level security for tenant-owned tables.
--
-- The application connects as a role that is neither a superuser nor the table owner (see
-- sql/app-role.sql), and FORCE makes the policies apply even to the owner. A row is visible only when
-- the transaction named its organization in `app.organization_id`, or when it runs in the explicit
-- system scope (`app.system = 'on'`, set per transaction by the application). Without either, every
-- query returns no rows and every write is refused.

CREATE FUNCTION app_can_see_org(org_id TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT org_id = current_setting('app.organization_id', true)
      OR current_setting('app.system', true) = 'on';
$$;

-- Tables that carry organization_id directly.
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organizations USING (app_can_see_org(id)) WITH CHECK (app_can_see_org(id));

ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organization_members USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invitations USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE github_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE github_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON github_connections USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE repositories FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON repositories USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON projects USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE analyses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analyses USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE analysis_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_issues FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analysis_issues USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE issue_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE issue_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON issue_events USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE debt_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE debt_scores FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON debt_scores USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE analysis_trend_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_trend_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analysis_trend_snapshots USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE debt_rule_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE debt_rule_configurations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON debt_rule_configurations USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notifications USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON reports USING (app_can_see_org(organization_id)) WITH CHECK (app_can_see_org(organization_id));

-- Tables that belong to an analysis: visible exactly when their analysis is.
ALTER TABLE analysis_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analysis_files
  USING (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)));

ALTER TABLE analysis_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_summaries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analysis_summaries
  USING (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)));

ALTER TABLE analysis_rule_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_rule_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analysis_rule_runs
  USING (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)));

ALTER TABLE analysis_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analysis_jobs
  USING (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM analyses a WHERE a.id = analysis_id AND app_can_see_org(a.organization_id)));
