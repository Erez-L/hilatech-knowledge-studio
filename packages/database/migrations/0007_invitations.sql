-- Invitations to join an organization. A member with the right to manage members invites an
-- email address; the address receives a link, and opening it adds the person as a member.
--
-- Only the SHA-256 of the link's token is stored, so a copy of this table cannot be used to
-- accept an invitation. An invitation is open while it is not accepted, not revoked and not
-- past expires_at; an organization has at most one open invitation per address.
--
-- Like memberships, this table has no tenant policy: an invitation is looked up by its token,
-- before the reader belongs to the organization. Every query by organization filters on
-- organization_id explicitly.
CREATE TABLE invitations (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  email                text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  role                 text NOT NULL CHECK (role IN ('admin', 'member')),
  locale               text NOT NULL CHECK (locale IN ('he', 'en')),
  token_hash           text NOT NULL UNIQUE,
  invited_by_user_id   uuid REFERENCES users (id) ON DELETE SET NULL,
  accepted_by_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL,
  accepted_at          timestamptz,
  revoked_at           timestamptz
);
CREATE UNIQUE INDEX invitations_one_open ON invitations (organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
-- Rows are kept as a record: the application marks them accepted or revoked and never deletes.
GRANT SELECT, INSERT, UPDATE ON invitations TO hks_app;
