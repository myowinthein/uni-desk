-- Keep a student's ID when they take over the primary profile.
ALTER TABLE workspace_profile ADD COLUMN primary_student_id uuid;
