ALTER TABLE super_admins
  ADD COLUMN session_version integer NOT NULL DEFAULT 0 CHECK (session_version >= 0);
