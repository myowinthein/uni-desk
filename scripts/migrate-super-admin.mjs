import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { Redis } from '@upstash/redis';

// Reads credentials from the process environment; never logs account or credential values.
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const origins = new Set();
let pool;
let client;
try {
  if (process.env.ADMIN_PASSKEY_ORIGIN) origins.add(new URL(process.env.ADMIN_PASSKEY_ORIGIN).origin);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--apply') continue;
    if (args[i] !== '--passkey-origin' || !args[i + 1]) throw new Error('arguments');
    const origin = new URL(args[++i]);
    if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost')) throw new Error('origin');
    origins.add(origin.origin);
  }
  const { ADMIN_USERNAME: username, ADMIN_PASSWORD_HASH: passwordHash, WORKSPACE_DATABASE_URL: connectionString } = process.env;
  if (!username || username.length > 200 || !/^[a-f0-9]{64}$/.test(passwordHash ?? '') || !connectionString) {
    throw new Error('configuration');
  }
  const redis = new Redis({
    url: process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN,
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
      // An unknown binding must be resolved before replacing the running authentication code.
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

  pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
  client = await pool.connect();
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '5s'");
  await client.query("SET LOCAL statement_timeout = '15s'");
  // Concurrent invocations of this one-time migration must not replace an existing account.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('uni-desk-super-admin-migration'))");
  const { rows: [tables] } = await client.query("SELECT to_regclass('public.super_admins') IS NOT NULL AS admins, to_regclass('public.super_admin_passkeys') IS NOT NULL AS passkeys");
  if (tables.admins !== tables.passkeys) throw new Error('partial-schema');
  let admin;
  if (tables.admins) {
    const { rows } = await client.query('SELECT id, username, password_hash FROM super_admins');
    admin = rows[0];
    if (admin && (admin.username !== username || admin.password_hash !== passwordHash)) throw new Error('existing-account');
  }
  if (!apply) {
    await client.query('ROLLBACK');
    console.log(JSON.stringify({ applied: false, accountExists: Boolean(admin), passkeysToCopy: passkeys.length }));
  } else {
    if (!tables.admins) await client.query(await readFile(new URL('../db/007-super-admin.sql', import.meta.url), 'utf8'));
    const { rows: [sessions] } = await client.query("SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'super_admins' AND column_name = 'session_version') AS ready");
    if (!sessions.ready) await client.query(await readFile(new URL('../db/008-super-admin-sessions.sql', import.meta.url), 'utf8'));
    if (!admin) {
      const { rows } = await client.query('INSERT INTO super_admins (username, password_hash) VALUES ($1, $2) RETURNING id', [username, passwordHash]);
      admin = rows[0];
    }
    for (const key of passkeys) {
      await client.query(
        `INSERT INTO super_admin_passkeys (id, admin_id, origin, user_handle, public_key, counter, transports, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
        [key.id, admin.id, key.origin, key.userHandle, key.publicKey, key.counter, JSON.stringify(key.transports ?? []), key.createdAt],
      );
    }
    const { rows: [verified] } = await client.query(
      'SELECT username = $1 AND password_hash = $2 AND enabled = true AS matches FROM super_admins WHERE id = $3',
      [username, passwordHash, admin.id],
    );
    if (!verified?.matches) throw new Error('verification');
    for (const key of passkeys) {
      const { rows: [copied] } = await client.query(
        `SELECT admin_id = $2 AND origin = $3 AND user_handle = $4 AND public_key = $5 AND counter >= $6 AS matches
         FROM super_admin_passkeys WHERE id = $1`,
        [key.id, admin.id, key.origin, key.userHandle, key.publicKey, key.counter],
      );
      if (!copied?.matches) throw new Error('passkey-verification');
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({ applied: true, credentialsVerified: true, passkeysCopied: passkeys.length, legacyRedisKeysPreserved: true }));
  }
} catch (error) {
  if (client) await client.query('ROLLBACK').catch(() => {});
  const reasons = {
    arguments: 'Use --apply and optional --passkey-origin <origin> arguments.',
    origin: 'Passkey origins must use HTTPS, or HTTP on localhost.',
    configuration: 'Supply the intended database, admin username and SHA-256 password hash.',
    'unknown-passkey-origin': 'Existing Redis passkeys need their original --passkey-origin before migration.',
    'invalid-passkey': 'An existing passkey could not be validated. No account changes were committed.',
    'partial-schema': 'Only part of the admin schema exists. Inspect it before continuing.',
    'existing-account': 'An admin account already exists with different credentials. It was preserved.',
    verification: 'Credential verification failed. No changes were committed.',
    'passkey-verification': 'Passkey verification failed. No changes were committed.',
  };
  console.error(reasons[error.message] ?? 'Admin migration did not complete. No credentials were logged.');
  process.exitCode = 1;
} finally {
  client?.release();
  if (pool) await pool.end();
}
