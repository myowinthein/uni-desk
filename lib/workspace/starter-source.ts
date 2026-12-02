import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { DISCOVER_UNI_SAMPLE_NAME } from './discover-uni';
import { storeWorkspaceSource } from './sources';
import { parseWorkspaceSpreadsheet } from './spreadsheet';

export async function storeWorkspaceStarterSource(client: PoolClient, workspaceId: string) {
  const csv = await readFile(join(process.cwd(), 'public/samples/discover-uni.csv'), 'utf8');
  await storeWorkspaceSource(client, workspaceId, DISCOVER_UNI_SAMPLE_NAME, parseWorkspaceSpreadsheet(csv));
}
