import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('draws tables and foreign keys from the final schema after applying migrations', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'uni-desk-schema-test-'));
  const root = fileURLToPath(new URL('../../', import.meta.url));
  try {
    await Promise.all([
      cp(join(root, 'db'), join(fixture, 'db'), { recursive: true }),
      mkdir(join(fixture, 'scripts')),
      mkdir(join(fixture, 'public')),
      symlink(join(root, 'node_modules'), join(fixture, 'node_modules'), 'junction'),
    ]);
    await Promise.all([
      ...['db-migrations.mjs', 'generate-database-schema.mjs'].map(name =>
        cp(join(root, 'scripts', name), join(fixture, 'scripts', name))),
      writeFile(join(fixture, 'db/900001-schema-fixture.sql'), `
        CREATE TABLE fixture_document (id integer PRIMARY KEY, obsolete text);
      `),
      writeFile(join(fixture, 'db/900002-schema-adjustment.sql'), `
        ALTER TABLE fixture_document DROP COLUMN obsolete;
        ALTER TABLE fixture_document ADD COLUMN workspace_ref text REFERENCES workspace_profile(owner_id);
      `),
    ]);

    await promisify(execFile)(process.execPath, ['scripts/generate-database-schema.mjs'], { cwd: fixture, timeout: 15_000 });
    const svg = await readFile(join(fixture, 'public/database-schema.svg'), 'utf8');

    expect(svg).toContain('>fixture_document</text>');
    expect(svg).toContain('>workspace_ref</text>');
    expect(svg).not.toContain('>obsolete</text>');
    expect(svg).toContain('fixture_document: FOREIGN KEY (workspace_ref) REFERENCES workspace_profile(owner_id)');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
}, 20_000);
