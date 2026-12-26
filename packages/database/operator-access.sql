-- What the operator role (hks_operator) may do. The operator API connects with this role and no other
-- (packages/database/src/operator.ts).
--
-- Applied by migrate() after every run, by the owner role, and only when the role exists: a deployment
-- that does not use the operator API has no such role and nothing here takes effect. The whole list is
-- set again each time, so removing a line here removes the right at the next deploy, and a new table or
-- column is closed to the role until it is named here.
--
-- The rule: account and usage figures only. The role has no right to a column that holds private
-- content (titles, file names, passages, questions, answers, summaries, error text, audit metadata),
-- to credentials, or to session tokens. PostgreSQL refuses such a query whatever the application asks.
DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'hks_operator') THEN RETURN; END IF;

  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM hks_operator;
  GRANT USAGE ON SCHEMA public TO hks_operator;

  GRANT SELECT (id, name, kind, created_at) ON organizations TO hks_operator;
  GRANT SELECT (organization_id, user_id, role, created_at) ON memberships TO hks_operator;
  GRANT SELECT (organization_id, status, created_at, updated_at) ON documents TO hks_operator;
  GRANT SELECT (organization_id, role, status, created_at) ON messages TO hks_operator;
  GRANT SELECT (organization_id, day, input_tokens, output_tokens) ON ai_budget_days TO hks_operator;
  GRANT SELECT (organization_id, user_id, model_id, provider_kind, input_tokens, output_tokens, created_at)
    ON usage_events TO hks_operator;

  -- Block and unblock: set disabled_at, end the sessions.
  GRANT SELECT (id, email, name, email_verified, disabled_at, created_at) ON users TO hks_operator;
  GRANT UPDATE (disabled_at, updated_at) ON users TO hks_operator;
  GRANT SELECT (user_id, updated_at) ON sessions TO hks_operator;
  GRANT DELETE ON sessions TO hks_operator;

  -- Contact-form requests are written to the operator, so their text is readable here.
  GRANT SELECT (id, name, email, company, message, locale, status, created_at) ON contact_leads TO hks_operator;
  GRANT UPDATE (status) ON contact_leads TO hks_operator;

  GRANT SELECT (id, organization_id, actor_user_id, action, target_id, outcome, created_at) ON audit_events TO hks_operator;
  GRANT INSERT (organization_id, actor_kind, action, target_type, target_id, outcome, correlation_id) ON audit_events TO hks_operator;

  -- Row level security: the tenant policies show this role nothing, so it gets policies of its own.
  FOREACH t IN ARRAY ARRAY['documents', 'messages', 'usage_events', 'ai_budget_days', 'audit_events'] LOOP
    IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'operator_read') THEN
      EXECUTE format('CREATE POLICY operator_read ON %I FOR SELECT TO hks_operator USING (true)', t);
    END IF;
  END LOOP;
  -- It may add its own actions to the audit trail, and cannot write one in a user's name. RESTRICTIVE:
  -- the existing audit_append policy admits every role for rows without an organization, so this one
  -- has to narrow that, not add to it.
  IF NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'audit_events' AND policyname = 'operator_append') THEN
    CREATE POLICY operator_append ON audit_events AS RESTRICTIVE FOR INSERT TO hks_operator
      WITH CHECK (actor_kind = 'system' AND actor_user_id IS NULL AND action LIKE 'operator.%');
  END IF;
END $$;
