ALTER TABLE workspace_temporary_session
  ADD COLUMN IF NOT EXISTS answer_cache_used boolean NOT NULL DEFAULT false;
