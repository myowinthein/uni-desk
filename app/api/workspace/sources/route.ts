import type { NextRequest } from 'next/server';
import { WORKSPACE_MAX_SOURCES, WORKSPACE_MAX_UPLOAD_BYTES } from '@/lib/workspace/contracts';
import { workspaceTransaction } from '@/lib/workspace/db';
import { publishWorkspace } from '@/lib/workspace/events';
import { withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { indexWorkspaceSource, storeWorkspaceSource } from '@/lib/workspace/sources';
import { labelWorkspaceSheets } from '@/lib/workspace/institutions';
import { parseWorkspaceSpreadsheet } from '@/lib/workspace/spreadsheet';

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request, WORKSPACE_MAX_UPLOAD_BYTES * 2);
    const filename = typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename || filename.length > 160 || !/\.(csv|xlsx|xls)$/i.test(filename) || typeof body?.csv !== 'string') {
      throw new WorkspaceError('Choose a CSV or Excel file.', 400);
    }
    if (body.csv.includes('\0')) throw new WorkspaceError('Choose a valid CSV or Excel file.', 400);
    if (Buffer.byteLength(body.csv) > WORKSPACE_MAX_UPLOAD_BYTES) {
      throw new WorkspaceError('Use a spreadsheet under 256 KB after conversion.', 413);
    }

    let sheets;
    try {
      sheets = labelWorkspaceSheets(parseWorkspaceSpreadsheet(body.csv), typeof body.institution === 'string' ? body.institution : '');
    } catch (error) {
      throw new WorkspaceError(error instanceof Error ? error.message : 'Could not read the spreadsheet.', 400);
    }

    const { source, rows } = await workspaceTransaction(async (client) => {
      const profile = await client.query('SELECT 1 FROM workspace_profile WHERE owner_id = $1 FOR UPDATE', [ownerId]);
      if (!profile.rowCount) throw new WorkspaceError('Complete your profile first.', 409);
      const existing = await client.query<{ filename: string }>('SELECT filename FROM workspace_source WHERE workspace_id = $1', [ownerId]);
      if (existing.rows.some((item) => item.filename === filename)) throw new WorkspaceError('A source with this filename already exists.', 409);
      if (existing.rows.length >= WORKSPACE_MAX_SOURCES) throw new WorkspaceError(`This workspace can hold up to ${WORKSPACE_MAX_SOURCES} sources.`, 409);
      const saved = await storeWorkspaceSource(client, ownerId, filename, sheets);
      await client.query("INSERT INTO workspace_activity (workspace_id, kind) VALUES ($1, 'upload')", [ownerId]);
      return saved;
    });

    await publishWorkspace(ownerId);
    await indexWorkspaceSource(ownerId, source.id, rows);
    return workspaceJson(source, 201);
  });
}
