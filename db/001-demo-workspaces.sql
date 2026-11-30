BEGIN;

CREATE TABLE workspace_auth_user (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  "emailVerified" boolean NOT NULL,
  image text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL
);

CREATE TABLE workspace_auth_session (
  id text PRIMARY KEY,
  "expiresAt" timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES workspace_auth_user(id) ON DELETE CASCADE
);

CREATE INDEX workspace_auth_session_user ON workspace_auth_session ("userId");

CREATE TABLE workspace_auth_account (
  id text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES workspace_auth_user(id) ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL
);

CREATE INDEX workspace_auth_account_user ON workspace_auth_account ("userId");

CREATE TABLE workspace_auth_verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL
);

CREATE INDEX workspace_auth_verification_identifier ON workspace_auth_verification (identifier);

CREATE TABLE workspace_auth_rate_limit (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  count integer NOT NULL,
  "lastRequest" bigint NOT NULL
);

CREATE TABLE workspace_mail_limit (
  address_hash text PRIMARY KEY,
  sent_at timestamptz NOT NULL
);

CREATE TABLE workspace_profile (
  owner_id text PRIMARY KEY REFERENCES workspace_auth_user(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_conversation (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspace_profile(owner_id) ON DELETE CASCADE,
  title text NOT NULL,
  mode text NOT NULL DEFAULT 'ai' CHECK (mode IN ('ai', 'requested', 'human', 'ended')),
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  guest_session_id uuid UNIQUE,
  UNIQUE (workspace_id, id)
);

CREATE INDEX workspace_conversation_recent ON workspace_conversation (workspace_id, updated_at DESC);

CREATE TABLE workspace_message (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL,
  conversation_id uuid NOT NULL,
  request_id uuid,
  role text NOT NULL CHECK (role IN ('guest', 'ai', 'admin')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  position bigint GENERATED ALWAYS AS IDENTITY,
  sources jsonb NOT NULL DEFAULT '[]',
  FOREIGN KEY (workspace_id, conversation_id)
    REFERENCES workspace_conversation(workspace_id, id) ON DELETE CASCADE,
  UNIQUE (workspace_id, conversation_id, request_id)
);

CREATE INDEX workspace_message_history ON workspace_message (workspace_id, conversation_id, position);

CREATE TABLE workspace_source (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspace_profile(owner_id) ON DELETE CASCADE,
  filename text NOT NULL,
  sheets jsonb NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, filename)
);

CREATE TABLE workspace_source_row (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL,
  source_id uuid NOT NULL,
  sheet text NOT NULL,
  row_number integer NOT NULL CHECK (row_number >= 2),
  excerpt text NOT NULL,
  search tsvector GENERATED ALWAYS AS (to_tsvector('simple', excerpt)) STORED,
  FOREIGN KEY (workspace_id, source_id)
    REFERENCES workspace_source(workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX workspace_row_source ON workspace_source_row (workspace_id, source_id);
CREATE INDEX workspace_row_search ON workspace_source_row USING gin (search);

CREATE TABLE workspace_activity (
  workspace_id text NOT NULL REFERENCES workspace_profile(owner_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('guest_message', 'upload', 'ai_failure', 'handoff')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX workspace_activity_recent ON workspace_activity (created_at);

COMMIT;
