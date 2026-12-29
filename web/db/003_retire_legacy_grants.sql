-- Only retire tables installed by this project's previous migration. Never
-- follow search_path into another schema or cascade into unrelated tables.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '001_mcp_oauth.sql') THEN
    EXECUTE format(
      'DROP TABLE IF EXISTS
         %1$I.mcp_security_audit_events, %1$I.mcp_mutations,
         %1$I.mcp_oauth_access_tokens, %1$I.mcp_oauth_refresh_tokens,
         %1$I.mcp_oauth_codes, %1$I.mcp_oauth_grants,
         %1$I.mcp_oauth_authorization_requests, %1$I.mcp_oauth_clients',
      current_schema()
    );
  END IF;
END $$;
