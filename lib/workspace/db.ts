import { Pool, type PoolClient } from 'pg';

let pool: Pool | undefined;

export function workspacePool() {
  const connectionString = process.env.WORKSPACE_DATABASE_URL;
  if (!connectionString) throw new Error('Workspace database is not configured');
  pool ??= new Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
  return pool;
}

export async function workspaceTransaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await workspacePool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
