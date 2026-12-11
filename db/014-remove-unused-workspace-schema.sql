ALTER TABLE public.workspace_conversation DROP COLUMN IF EXISTS guest_session_id;
ALTER TABLE public.workspace_source DROP COLUMN IF EXISTS enabled;
ALTER TABLE public.workspace_auth_user DROP COLUMN IF EXISTS image;

DROP TABLE IF EXISTS public.workspace_auth_rate_limit;

-- Keyword search compares tokens, and legacy verification cleanup matches normalized email addresses.
DROP INDEX IF EXISTS public.workspace_row_search;
DROP INDEX IF EXISTS public.workspace_auth_verification_identifier;
