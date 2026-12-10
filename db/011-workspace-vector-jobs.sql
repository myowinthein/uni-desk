BEGIN;

CREATE TABLE IF NOT EXISTS workspace_vector_job (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspace_profile(owner_id) ON DELETE CASCADE,
  source_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('index', 'retire', 'remove')),
  row_ids uuid[] NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  blocked_issue text
);

CREATE INDEX IF NOT EXISTS workspace_vector_job_due ON workspace_vector_job (next_attempt_at)
  WHERE blocked_issue IS NULL;
CREATE INDEX IF NOT EXISTS workspace_vector_job_owner ON workspace_vector_job (workspace_id);

COMMIT;
