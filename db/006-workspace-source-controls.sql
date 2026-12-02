BEGIN;

ALTER TABLE workspace_source
  ADD COLUMN enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN inherited boolean NOT NULL DEFAULT false;

-- Existing workspaces already have their own Discover Uni starter copy.
UPDATE workspace_source SET inherited = true WHERE filename = 'Discover Uni sample.csv';

COMMIT;
