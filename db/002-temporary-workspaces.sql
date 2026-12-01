BEGIN;

CREATE TABLE IF NOT EXISTS workspace_temporary_session (
  owner_id text PRIMARY KEY REFERENCES workspace_auth_user(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour',
  max_expires_at timestamptz NOT NULL DEFAULT now() + interval '4 hours',
  CHECK (expires_at <= max_expires_at)
);

CREATE INDEX IF NOT EXISTS workspace_temporary_expiry ON workspace_temporary_session(expires_at);

COMMIT;
