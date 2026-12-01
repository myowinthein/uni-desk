BEGIN;

ALTER TABLE workspace_profile ADD COLUMN IF NOT EXISTS gemini_model text;
ALTER TABLE workspace_profile ADD COLUMN IF NOT EXISTS student_name text NOT NULL DEFAULT 'Jamie Chen';
ALTER TABLE workspace_profile ADD COLUMN IF NOT EXISTS student_program text NOT NULL DEFAULT 'Computer Science';

COMMIT;
