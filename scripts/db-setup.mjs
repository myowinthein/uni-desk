import { readFile } from 'node:fs/promises';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs, parseEnv } from 'node:util';
import { Client } from 'pg';
import { adminPasswordLengthError, MAX_ADMIN_USERNAME_LENGTH } from '../lib/admin-account-policy.mjs';
import { hashAdminPassword, isCommonAdminPassword } from '../lib/admin-credentials.mjs';
import { applyMigrations, migrationPlan, readMigrations, SetupError } from './db-migrations.mjs';
import {
  findLegacySuperAdmin, importLegacySuperAdmin, legacySuperAdminError, readLegacySuperAdmin,
} from './migrate-super-admin.mjs';

const usage = `Usage: npm run db:setup -- [options]

  --owner-env <file>     Read the direct owner WORKSPACE_DATABASE_URL from this file
  --preview              Show the plan without changing the database
  --import-legacy-admin Import the former environment-based account and Redis passkeys
  --passkey-origin <url> Include a previous passkey origin (repeat as needed)
  --help                 Show command help`;

async function readEnvironment(file, optional = false) {
  let contents;
  try {
    contents = await readFile(file, 'utf8');
  } catch (error) {
    if (optional && error.code === 'ENOENT') return {};
    throw new SetupError('Could not read the requested environment file.');
  }
  return parseEnv(contents);
}

function terminal() {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new SetupError('Use an interactive terminal for setup. To preview without prompts, supply --preview and --owner-env.');
  }
  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (hidden) done();
      else stdout.write(chunk, encoding, done);
    },
  });
  const readline = createInterface({ input: stdin, output, terminal: true, historySize: 0 });
  const cancelled = new AbortController();
  readline.once('SIGINT', () => readline.close());
  readline.once('close', () => cancelled.abort());
  return {
    async ask(prompt, secret = false) {
      if (!secret) return readline.question(prompt, { signal: cancelled.signal });
      stdout.write(prompt);
      hidden = true;
      try {
        return await readline.question('', { signal: cancelled.signal });
      } finally {
        hidden = false;
        stdout.write('\n');
      }
    },
    close() { readline.close(); },
  };
}

async function newAdmin(prompt) {
  const username = (await prompt.ask('Super Admin username: ')).trim();
  if (!username || Array.from(username).length > MAX_ADMIN_USERNAME_LENGTH || /[\u0000-\u001f\u007f]/.test(username)) {
    throw new SetupError(`Use a username of 1–${MAX_ADMIN_USERNAME_LENGTH} characters with no control characters.`);
  }
  const password = await prompt.ask('Super Admin password: ', true);
  const lengthError = adminPasswordLengthError(password);
  if (lengthError) throw new SetupError(lengthError);
  if (isCommonAdminPassword(password, username)) {
    throw new SetupError('Choose a harder-to-guess password, such as a unique passphrase.');
  }
  if (password !== await prompt.ask('Confirm password: ', true)) {
    throw new SetupError('The passwords do not match.');
  }
  return { username, passwordHash: await hashAdminPassword(password) };
}

async function inspect(client, migrations, legacy) {
  const plan = await migrationPlan(client, migrations);
  let hasAdmin = false;
  if (plan.hasAdminTable) {
    if (legacy) {
      hasAdmin = Boolean(await findLegacySuperAdmin(client, legacy));
    } else {
      const { rows: [result] } = await client.query('SELECT EXISTS (SELECT 1 FROM public.super_admins) AS present');
      hasAdmin = result.present;
    }
  }
  return { ...plan, hasAdmin };
}

function printPlan(target, connection, plan, legacy) {
  const endpoint = `${connection.hostname}:${connection.port || '5432'}`;
  console.log(`Database: ${JSON.stringify(target)} at ${endpoint}`);
  console.log('Pending migrations: ' + (plan.pending.map(migration => migration.name).join(', ') || 'none'));
  if (plan.adopted.length) {
    console.log('Record existing schema: ' + plan.adopted.map(migration => migration.name).join(', '));
  }
  console.log(legacy
    ? `Super Admin: import the legacy account and ${legacy.passkeys.length} passkey(s).`
    : plan.hasAdmin ? 'Super Admin: keep the existing account.' : 'Super Admin: create an account.');
}

let client;
let prompt;
let writing = false;
let committing = false;

try {
  let options;
  try {
    ({ values: options } = parseArgs({
      options: {
        'owner-env': { type: 'string' },
        preview: { type: 'boolean' },
        'import-legacy-admin': { type: 'boolean' },
        'passkey-origin': { type: 'string', multiple: true },
        help: { type: 'boolean' },
      },
    }));
  } catch {
    throw new SetupError(usage);
  }
  if (options.help) {
    console.log(usage);
  } else {
    if (options['passkey-origin'] && !options['import-legacy-admin']) {
      throw new SetupError('Use --passkey-origin with --import-legacy-admin.');
    }
    const migrations = await readMigrations();
    const ownerFile = options['owner-env'];
    const ownerEnv = ownerFile === undefined ? undefined : await readEnvironment(ownerFile);
    const connectionString = ownerEnv
      ? ownerEnv.WORKSPACE_DATABASE_URL
      : await (prompt = terminal()).ask('Direct PostgreSQL owner URL: ', true);
    let connection;
    try {
      connection = new URL(connectionString);
      if (!['postgres:', 'postgresql:'].includes(connection.protocol) || !connection.hostname) throw new Error();
    } catch {
      throw new SetupError('Supply the direct PostgreSQL owner URL.');
    }
    client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
    client.on('error', () => {}); // Surface connection loss through the next query without printing connection details.
    await client.connect();
    const { rows: [database] } = await client.query('SELECT current_database() AS name');
    let legacy;
    if (options['import-legacy-admin']) {
      const local = await readEnvironment(new URL('../.env.local', import.meta.url), true);
      legacy = await readLegacySuperAdmin({ ...local, ...process.env, ...ownerEnv }, options['passkey-origin'] ?? []);
    }

    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const planned = await inspect(client, migrations, legacy);
    await client.query('COMMIT');
    printPlan(database.name, connection, planned, legacy);
    const hasChanges = !planned.hasHistory || planned.pending.length > 0 || !planned.hasAdmin || Boolean(legacy);
    if (options.preview || !hasChanges) {
      console.log(options.preview ? 'Preview complete. No changes applied.' : 'Setup is already up to date.');
    } else {
      prompt ??= terminal();
      const answer = await prompt.ask('Apply this plan? [y/N] ');
      if (answer.trim().toLowerCase() !== 'y') {
        console.log('Setup cancelled.');
      } else {
        const admin = !legacy && !planned.hasAdmin ? await newAdmin(prompt) : undefined;
        prompt.close();
        await client.query('BEGIN');
        writing = true;
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '60s'");
        await client.query('SET LOCAL search_path TO public');
        // Share the lock with the standalone legacy importer.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('uni-desk-super-admin-migration'))");
        const current = await inspect(client, migrations, legacy);
        if (JSON.stringify(current) !== JSON.stringify(planned)) {
          throw new SetupError('The setup plan changed. Run setup again to review the current database.');
        }
        await applyMigrations(client, current);
        if (legacy) {
          await importLegacySuperAdmin(client, legacy, await findLegacySuperAdmin(client, legacy));
        } else if (admin) {
          await client.query('INSERT INTO public.super_admins (username, password_hash) VALUES ($1, $2)', [
            admin.username, admin.passwordHash,
          ]);
        }
        committing = true;
        await client.query('COMMIT');
        console.log('Database setup complete. Run npm run dev to start Uni Desk.');
      }
    }
  }
} catch (error) {
  if (writing) await client.query('ROLLBACK').catch(() => {});
  const code = /^[A-Z0-9]{5}$/.test(error?.code ?? '') ? ` (PostgreSQL ${error.code})` : '';
  const message = error instanceof SetupError ? error.message : legacySuperAdminError(error);
  const failure = committing
    ? 'Commit could not be confirmed. Run setup with --preview to check the migration history.'
    : message ?? `Database setup did not complete${code}.`;
  console.error(error?.name === 'AbortError' ? 'Setup cancelled.' : failure);
  process.exitCode = 1;
} finally {
  prompt?.close();
  await client?.end().catch(() => {});
}
