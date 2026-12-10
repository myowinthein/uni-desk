import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { Redis } from '@upstash/redis';

// Reads credentials from the process environment and never logs their values.
export async function readLegacySuperAdmin(env, passkeyOrigins) {
  const { ADMIN_USERNAME: username, ADMIN_PASSWORD_HASH: passwordHash } = env;
  if (!username || username.length > 200 || !/^[a-f0-9]{64}$/.test(passwordHash ?? '')) {
    throw new Error('configuration');
  }
  const origins = new Set();
  if (env.ADMIN_PASSKEY_ORIGIN) origins.add(new URL(env.ADMIN_PASSKEY_ORIGIN).origin);
  for (const value of passkeyOrigins) {
    const origin = new URL(value);
    if (origin.protocol !== 'https:' && (origin.protocol !== 'http:' || origin.hostname !== 'localhost')) {
      throw new Error('origin');
    }
    origins.add(origin.origin);
  }

  const redis = new Redis({
    url: env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL,
    token: env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN,
  });
  const knownKeys = new Map([...origins].map(origin => {
    const account = createHash('sha256').update(JSON.stringify([origin, username])).digest('hex');
    return [`admin:passkeys:${account}`, { origin, userHandle: Buffer.from(account, 'hex').toString('base64url') }];
  }));
  const passkeys = [];
  let cursor = 0;
  do {
    const page = await redis.scan(cursor, { match: 'admin:passkeys:*', count: 100 });
    cursor = Number(page[0]);
    for (const key of page[1]) {
      const binding = knownKeys.get(key);
      if (!binding) throw new Error('unknown-passkey-origin');
      for (const saved of await redis.hvals(key)) {
        if (!saved || typeof saved.id !== 'string' || typeof saved.publicKey !== 'string'
          || !Number.isSafeInteger(saved.counter) || saved.counter < 0
          || !Number.isFinite(Date.parse(saved.createdAt))
          || (saved.transports !== undefined && !Array.isArray(saved.transports))) throw new Error('invalid-passkey');
        passkeys.push({ ...saved, ...binding });
      }
    }
  } while (cursor !== 0);
  return { username, passwordHash, passkeys };
}

export async function findLegacySuperAdmin(client, { username, passwordHash }) {
  const { rows: [admin] } = await client.query('SELECT id, username, password_hash FROM public.super_admins');
  if (admin && (admin.username !== username || admin.password_hash !== passwordHash)) {
    throw new Error('existing-account');
  }
  return admin;
}

export async function importLegacySuperAdmin(client, { username, passwordHash, passkeys }, admin) {
  if (!admin) {
    const { rows } = await client.query(
      'INSERT INTO public.super_admins (username, password_hash) VALUES ($1, $2) RETURNING id',
      [username, passwordHash],
    );
    [admin] = rows;
  }
  for (const key of passkeys) {
    await client.query(
      `INSERT INTO public.super_admin_passkeys (id, admin_id, origin, user_handle, public_key, counter, transports, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
      [key.id, admin.id, key.origin, key.userHandle, key.publicKey, key.counter, JSON.stringify(key.transports ?? []), key.createdAt],
    );
  }
  const { rows: [verified] } = await client.query(
    'SELECT username = $1 AND password_hash = $2 AND enabled = true AS matches FROM public.super_admins WHERE id = $3',
    [username, passwordHash, admin.id],
  );
  if (!verified?.matches) throw new Error('verification');
  for (const key of passkeys) {
    const { rows: [copied] } = await client.query(
      `SELECT admin_id = $2 AND origin = $3 AND user_handle = $4 AND public_key = $5 AND counter >= $6 AS matches
       FROM public.super_admin_passkeys WHERE id = $1`,
      [key.id, admin.id, key.origin, key.userHandle, key.publicKey, key.counter],
    );
    if (!copied?.matches) throw new Error('passkey-verification');
  }
}

const legacyErrors = new Map([
  ['arguments', 'Use --apply and optional --passkey-origin <origin> arguments.'],
  ['origin', 'Passkey origins must use HTTPS, or HTTP on localhost.'],
  ['configuration', 'Supply the intended database, admin username and SHA-256 password hash.'],
  ['unknown-passkey-origin', 'Existing Redis passkeys need their original --passkey-origin before migration.'],
  ['invalid-passkey', 'An existing passkey could not be validated. No account changes were committed.'],
  ['partial-schema', 'Only part of the admin schema exists. Inspect it before continuing.'],
  ['existing-account', 'A different Super Admin account already exists. It was preserved.'],
  ['verification', 'Credential verification failed. No changes were committed.'],
  ['passkey-verification', 'Passkey verification failed. No changes were committed.'],
]);

export function legacySuperAdminError(error) {
  return legacyErrors.get(error?.message);
}

async function main(args) {
  let pool;
  let client;
  try {
    const apply = args.includes('--apply');
    const origins = [];
    for (let i = 0; i < args.length; i += 1) {
      if (args[i] === '--apply') continue;
      if (args[i] !== '--passkey-origin' || !args[i + 1]) throw new Error('arguments');
      origins.push(args[++i]);
    }
    const connectionString = process.env.WORKSPACE_DATABASE_URL;
    if (!connectionString) throw new Error('configuration');
    const legacy = await readLegacySuperAdmin(process.env, origins);
    pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    await client.query('SET LOCAL search_path TO public');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('uni-desk-super-admin-migration'))");
    const { rows: [tables] } = await client.query("SELECT to_regclass('public.super_admins') IS NOT NULL AS admins, to_regclass('public.super_admin_passkeys') IS NOT NULL AS passkeys");
    if (tables.admins !== tables.passkeys) throw new Error('partial-schema');
    const admin = tables.admins ? await findLegacySuperAdmin(client, legacy) : undefined;
    if (!apply) {
      await client.query('ROLLBACK');
      console.log(JSON.stringify({ applied: false, accountExists: Boolean(admin), passkeysToCopy: legacy.passkeys.length }));
      return;
    }
    if (!tables.admins) await client.query(await readFile(new URL('../db/007-super-admin.sql', import.meta.url), 'utf8'));
    const { rows: [sessions] } = await client.query("SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'super_admins' AND column_name = 'session_version') AS ready");
    if (!sessions.ready) await client.query(await readFile(new URL('../db/008-super-admin-sessions.sql', import.meta.url), 'utf8'));
    await importLegacySuperAdmin(client, legacy, admin);
    await client.query('COMMIT');
    console.log(JSON.stringify({ applied: true, credentialsVerified: true, passkeysCopied: legacy.passkeys.length, legacyRedisKeysPreserved: true }));
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error(legacySuperAdminError(error) ?? 'Admin migration did not complete. No credentials were logged.');
    process.exitCode = 1;
  } finally {
    client?.release();
    if (pool) await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
