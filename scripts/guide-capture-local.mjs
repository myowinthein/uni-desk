import { spawn, execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { applyMigrations, readMigrations } from './db-migrations.mjs';

export const run = promisify(execFile);

async function loopbackPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

export async function withLocalGuide(root, capture) {
  const scratch = await mkdtemp(join(tmpdir(), 'ud-guide-'));
  const app = join(scratch, 'app-copy');
  const postgres = join(scratch, 'postgres');
  const socket = join(scratch, 'socket');
  const env = { PATH: process.env.PATH, LC_ALL: 'C', NEXT_TELEMETRY_DISABLED: '1' };
  const services = [];
  const cancelled = new AbortController();
  let pool;

  function start(command, args, overrides = {}) {
    const child = spawn(command, args, {
      cwd: scratch, detached: true, env, stdio: ['ignore', 'pipe', 'pipe'], ...overrides,
    });
    const service = { child, log: '', closed: false };
    const append = chunk => { service.log = (service.log + chunk.toString()).slice(-6000); };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', append);
    service.finished = new Promise(resolve => child.once('close', () => { service.closed = true; resolve(); }));
    services.push(service);
    return service;
  }

  function stop(service, signal = 'SIGTERM') {
    if (!service.child.pid || service.closed) return;
    try { process.kill(-service.child.pid, signal); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  }

  function cancel() {
    cancelled.abort();
    for (const service of services.toReversed()) stop(service);
  }

  async function waitUntilReady(service, check, label) {
    for (let attempt = 0; attempt < 240; attempt++) {
      cancelled.signal.throwIfAborted();
      if (service.closed) break;
      try { if (await check()) return; } catch { /* Wait for the local service to listen. */ }
      await setTimeout(250, undefined, { signal: cancelled.signal });
    }
    throw new Error(`${label} did not start.\n${service.log}`);
  }

  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    await mkdir(app);
    await mkdir(socket, { mode: 0o700 });
    // Start Next in a separate checkout without env files or the running dev server's cache.
    await Promise.all(['app', 'lib', 'legal', 'public', 'middleware.ts', 'next-env.d.ts', 'next.config.js', 'package.json', 'tsconfig.json']
      .map(name => cp(join(root, name), join(app, name), { recursive: true, filter: from => !/(?:^|\/)\.env(?:\.|$)/.test(from) })));
    await symlink(join(root, 'node_modules'), join(app, 'node_modules'), 'junction');

    const username = 'guide_capture';
    await run('initdb', ['-D', postgres, '-U', username, '--auth-local=trust', '--auth-host=reject', '--no-locale', '--encoding=UTF8'], { env });
    const database = start('postgres', ['-D', postgres, '-h', '', '-k', socket]);
    pool = new Pool({ host: socket, port: 5432, user: username, database: 'postgres', max: 1, connectionTimeoutMillis: 500 });
    pool.on('error', () => {}); // A terminated local database is handled by the capture or its cleanup.
    await waitUntilReady(database, async () => Boolean(await pool.query('SELECT 1')), 'PostgreSQL');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await applyMigrations(client, { adopted: [], pending: await readMigrations(), hasHistory: false });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    const [redisPort, port] = await Promise.all([loopbackPort(), loopbackPort()]);
    const redis = start('redis-server', ['--bind', '127.0.0.1', '--port', String(redisPort), '--save', '', '--appendonly', 'no']);
    await waitUntilReady(redis, () => redis.log.includes('Ready to accept connections'), 'Redis');
    const origin = `http://127.0.0.1:${port}`;
    const next = start(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: app,
      env: {
        ...env,
        WORKSPACE_DATABASE_URL: `postgresql://${username}@localhost/postgres?host=${encodeURIComponent(socket)}`,
        REDIS_URL: `redis://127.0.0.1:${redisPort}`,
        FIRECRAWL_API_KEY: 'guide-capture-fixture',
      },
    });
    await waitUntilReady(next, async () => {
      const response = await fetch(`${origin}/icon.png`, { signal: AbortSignal.timeout(3000) });
      return response.ok;
    }, 'Uni Desk');
    await capture({ origin, pool, scratch, signal: cancelled.signal });
    cancelled.signal.throwIfAborted();
  } finally {
    process.removeListener('SIGINT', cancel);
    process.removeListener('SIGTERM', cancel);
    await pool?.end();
    for (const service of services.toReversed()) {
      stop(service);
      await Promise.race([service.finished, setTimeout(3500, undefined, { ref: false })]);
      stop(service, 'SIGKILL');
      await service.finished;
    }
    await rm(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
