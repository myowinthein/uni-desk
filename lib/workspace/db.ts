import { Socket } from 'node:net';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { classifyWorkspaceDatabaseError, WorkspaceDatabaseError } from './database-error.mjs';

let pool: Pool | undefined;

function workspaceSocket() {
  const socket = new Socket();
  const connect = socket.connect.bind(socket);
  socket.connect = (...args: unknown[]) => {
    const [port, host] = args;
    // Give each TCP address time to respond on high-latency routes before Node tries the next one.
    if (typeof port === 'number' && typeof host === 'string') {
      return connect({ port, host, autoSelectFamilyAttemptTimeout: 1000 });
    }
    return Reflect.apply(connect, socket, args);
  };
  return socket;
}

function connectionPool() {
  const connectionString = process.env.WORKSPACE_DATABASE_URL;
  if (!connectionString) throw new WorkspaceDatabaseError('unavailable');
  if (!pool) {
    pool = new Pool({ connectionString, stream: workspaceSocket, max: 5, connectionTimeoutMillis: 12000, idleTimeoutMillis: 10000 });
    pool.on('error', error => {
      const { issue, code } = classifyWorkspaceDatabaseError(error);
      console.warn('Idle workspace database connection failed', { issue, code });
    });
  }
  return pool;
}

export type WorkspaceQuery = {
  query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<Row>>;
};

function databaseQuery(db: Pool | PoolClient): WorkspaceQuery {
  return {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      try { return await (values === undefined ? db.query<Row>(sql) : db.query<Row>(sql, values)); }
      catch (error) { throw classifyWorkspaceDatabaseError(error); }
    },
  };
}

export function workspacePool() {
  const db = connectionPool();
  return { ...databaseQuery(db), end: () => db.end() };
}

export async function workspaceTransaction<T>(work: (client: WorkspaceQuery) => Promise<T>, { retryRollback = false } = {}) {
  try { return await runTransaction(work); }
  catch (error) {
    if (!retryRollback || !(error instanceof WorkspaceDatabaseError) || error.issue !== 'conflict') throw error;
    return runTransaction(work);
  }
}

async function runTransaction<T>(work: (client: WorkspaceQuery) => Promise<T>) {
  const client = await connectionPool().connect().catch(error => { throw classifyWorkspaceDatabaseError(error); });
  const db = databaseQuery(client);
  let committing = false;
  let discard = false;
  try {
    await db.query('BEGIN');
    const result = await work(db);
    committing = true;
    await db.query('COMMIT');
    return result;
  } catch (error) {
    try { await db.query('ROLLBACK'); }
    catch { discard = true; }
    if (committing && error instanceof WorkspaceDatabaseError && error.issue === 'temporary') {
      discard = true;
      throw new WorkspaceDatabaseError('unconfirmed', error.code);
    }
    throw error;
  } finally {
    if (discard) client.release(true);
    else client.release();
  }
}
