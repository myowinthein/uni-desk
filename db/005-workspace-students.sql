BEGIN;

CREATE TABLE workspace_additional_student (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL REFERENCES workspace_profile(owner_id) ON DELETE CASCADE,
  slot smallint NOT NULL CHECK (slot BETWEEN 2 AND 3),
  name text NOT NULL,
  program text NOT NULL DEFAULT '',
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, slot)
);

-- A null student keeps each existing conversation with its original student.
ALTER TABLE workspace_conversation
  ADD COLUMN student_id uuid,
  ADD CONSTRAINT workspace_conversation_student
    FOREIGN KEY (workspace_id, student_id)
    REFERENCES workspace_additional_student(workspace_id, id) ON DELETE CASCADE;

COMMIT;
