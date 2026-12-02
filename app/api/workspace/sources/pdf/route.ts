import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { PoolClient } from 'pg';
import { WORKSPACE_MAX_PDF_BYTES, WORKSPACE_PDF_PAGE_BUDGET, isWorkspacePdf } from '@/lib/workspace/contracts';
import { workspaceTransaction } from '@/lib/workspace/db';
import { publishWorkspace } from '@/lib/workspace/events';
import { withWorkspace, workspaceBody, WorkspaceError, workspaceJson } from '@/lib/workspace/http';
import { labelWorkspaceSheets } from '@/lib/workspace/institutions';
import { parseWorkspacePdf, readWorkspacePdf } from '@/lib/workspace/pdf';
import { releasePdfImport, reservePdfPages } from '@/lib/workspace/pdf-budget';
import { checkWorkspaceSourceSlot, saveWorkspaceUpload } from '@/lib/workspace/source-upload';
import { indexWorkspaceSource } from '@/lib/workspace/sources';

export const maxDuration = 60;

async function lockActiveWorkspace(client: PoolClient, ownerId: string) {
  const { rows: [session] } = await client.query<{ maxExpiresAt: Date }>(
    `SELECT s.max_expires_at AS "maxExpiresAt"
     FROM workspace_temporary_session s JOIN workspace_auth_user u ON s.owner_id = u.id
     WHERE u.id = $1 AND s.expires_at > now() FOR KEY SHARE OF u`, [ownerId],
  );
  if (!session) throw new WorkspaceError('This workspace has expired. Open a new workspace to upload a source.', 401);
  return session;
}

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const apiKey = process.env.LLAMA_CLOUD_API_KEY;
    if (!apiKey) throw new WorkspaceError('PDF uploads are unavailable. You can upload a spreadsheet.', 503);
    const body = await workspaceBody(request, Math.ceil(WORKSPACE_MAX_PDF_BYTES / 3) * 4 + 4096);
    const filename = typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename || filename.length > 160 || !isWorkspacePdf(filename)) throw new WorkspaceError('Choose a valid PDF filename.', 400);
    const institution = typeof body?.institution === 'string' ? body.institution : '';
    // Validate the institution before spending provider credits.
    try { labelWorkspaceSheets([], institution); }
    catch (error) { throw new WorkspaceError(error instanceof Error ? error.message : 'Enter a valid institution name.', 400); }
    const { bytes, pageCount } = await readWorkspacePdf(body?.file);
    const operation = randomUUID();
    const reservation = await workspaceTransaction(async (client) => {
      const session = await lockActiveWorkspace(client, ownerId);
      await checkWorkspaceSourceSlot(client, ownerId, filename);
      return reservePdfPages(ownerId, operation, pageCount, session.maxExpiresAt);
    });
    if (reservation === 'busy') throw new WorkspaceError('A PDF is already processing in this workspace.', 409);
    if (reservation === 'workspace') {
      throw new WorkspaceError(`This workspace has reached its ${WORKSPACE_PDF_PAGE_BUDGET}-page PDF limit. You can upload a spreadsheet.`, 429);
    }
    if (reservation === 'site') throw new WorkspaceError('PDF imports have reached the demo’s monthly limit. You can upload a spreadsheet.', 429);
    if (reservation !== 'ok') throw new WorkspaceError('PDF uploads are temporarily unavailable. You can upload a spreadsheet.', 503);

    try {
      const sheets = labelWorkspaceSheets(await parseWorkspacePdf(apiKey, bytes, pageCount), institution);
      const { source, rows } = await workspaceTransaction(async client => {
        await lockActiveWorkspace(client, ownerId);
        return saveWorkspaceUpload(client, ownerId, filename, sheets);
      });
      await Promise.all([publishWorkspace(ownerId), indexWorkspaceSource(ownerId, source.id, rows)]);
      return workspaceJson({ ...source, pageCount }, 201);
    } finally {
      await releasePdfImport(ownerId, operation).catch(() => {});
    }
  });
}
