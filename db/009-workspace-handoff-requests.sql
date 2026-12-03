BEGIN;

ALTER TABLE workspace_conversation ADD COLUMN IF NOT EXISTS staff_requested_at timestamptz;
UPDATE workspace_conversation SET staff_requested_at = updated_at
WHERE mode = 'requested' AND staff_requested_at IS NULL;

COMMIT;
