CREATE TABLE super_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton),
  username text NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 1 AND 200),
  password_hash text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE super_admin_passkeys (
  id text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES super_admins(id) ON DELETE CASCADE,
  origin text NOT NULL,
  user_handle text NOT NULL,
  public_key text NOT NULL,
  counter bigint NOT NULL CHECK (counter >= 0),
  transports jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(transports) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX super_admin_passkeys_account ON super_admin_passkeys (admin_id, origin);
