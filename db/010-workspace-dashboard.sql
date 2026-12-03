BEGIN;

ALTER TABLE workspace_source ADD COLUMN IF NOT EXISTS original_size_bytes integer CHECK (original_size_bytes >= 0);
ALTER TABLE workspace_message ADD COLUMN IF NOT EXISTS reply_model text;
ALTER TABLE workspace_temporary_session ADD COLUMN IF NOT EXISTS extended_at timestamptz[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS workspace_gemini_usage (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspace_profile(owner_id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('reply', 'title', 'summary')),
  model text NOT NULL,
  responded boolean NOT NULL,
  input_tokens integer,
  output_tokens integer,
  total_tokens integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workspace_gemini_usage_workspace ON workspace_gemini_usage (workspace_id);

COMMIT;
