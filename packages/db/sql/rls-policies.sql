-- Defense-in-depth PostgreSQL Row-Level Security (RLS) policies for SocialGuard
-- Apply in production PostgreSQL environments using a non-superuser application DB role.
-- Application transactions set: SET LOCAL app.current_org_id = '<org-uuid>';

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'organization_memberships',
    'invitations',
    'social_accounts',
    'posts',
    'analytics_snapshots',
    'api_keys',
    'oauth_clients',
    'ai_approval_requests',
    'mcp_tool_invocations'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I USING (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid);',
      tbl
    );
  END LOOP;
END $$;
