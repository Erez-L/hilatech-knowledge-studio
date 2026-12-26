-- Acceptance of the terms and the privacy policy, and deletion of records whose time has passed.
-- Additive: no row is changed or deleted by this migration.
--
-- One row each time a person accepts a version. `document_hash` is the SHA-256 of both texts as they
-- were served, so a row still says what was accepted if a file is later edited under the same version.
-- Like memberships this belongs to a person, not to an organization, so it has no tenant policy.
CREATE TABLE legal_acceptances (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  version        text NOT NULL CHECK (char_length(version) BETWEEN 1 AND 40),
  document_hash  text NOT NULL CHECK (document_hash ~ '^[0-9a-f]{64}$'),
  locale         text NOT NULL CHECK (locale IN ('he', 'en')),
  source         text NOT NULL CHECK (source IN ('sign_up', 'invitation', 'sign_in')),
  accepted_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, version)
);
-- A record of what happened: the application adds rows and never changes them.
GRANT SELECT, INSERT ON legal_acceptances TO hks_app;

-- The application role cannot read or delete contact requests and cannot delete audit events. This
-- function runs with the owner's rights and does one thing only: it deletes what is older than the
-- periods written here. The caller cannot choose a period, so it cannot be used to remove newer records.
CREATE OR REPLACE FUNCTION purge_expired_records()
RETURNS TABLE (contact_requests bigint, audit_records bigint, session_records bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.contact_leads WHERE created_at < now() - interval '12 months';
  GET DIAGNOSTICS contact_requests = ROW_COUNT;
  DELETE FROM public.audit_events WHERE created_at < now() - interval '24 months';
  GET DIAGNOSTICS audit_records = ROW_COUNT;
  DELETE FROM public.sessions WHERE updated_at < now() - interval '24 months' AND expires_at < now();
  GET DIAGNOSTICS session_records = ROW_COUNT;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION purge_expired_records() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_records() TO hks_app;
