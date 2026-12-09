import { Socket } from 'node:net';
import { Pool, type PoolClient } from 'pg';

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

export function workspacePool() {
  const connectionString = process.env.WORKSPACE_DATABASE_URL;
  if (!connectionString) throw new Error('Workspace database is not configured');
  pool ??= new Pool({ connectionString, stream: workspaceSocket, max: 5, connectionTimeoutMillis: 12000, idleTimeoutMillis: 10000 });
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
