import { waitUntil } from '@vercel/functions';
import type { NextRequest } from 'next/server';
import { SOURCE_FILENAME_MAX_LENGTH, WORKSPACE_MAX_UPLOAD_BYTES } from '@/lib/workspace/contracts';
import { workspaceTransaction } from '@/lib/workspace/db';
import { publishWorkspace, workspaceEventOrigin } from '@/lib/workspace/events';
import { spreadsheetFallback, withWorkspace, WorkspaceError, workspaceBody, workspaceJson } from '@/lib/workspace/http';
import { checkWorkspaceSourceSlot, lockActiveWorkspace, saveWorkspaceUpload } from '@/lib/workspace/source-upload';
import { indexWorkspaceSource } from '@/lib/workspace/sources';
import { parseWorkspaceSpreadsheet, validateWorkspaceSpreadsheet } from '@/lib/workspace/spreadsheet';
import { isSpreadsheetFilename, LlamaSpreadsheetLimitError, parseLlamaSpreadsheet, readLlamaSpreadsheet } from '@/lib/workspace/llama-spreadsheet';
import { reserveSpreadsheetCredits } from '@/lib/workspace/spreadsheet-budget';
import { startWorkspaceVectorJobs } from '@/lib/workspace/vector-jobs';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  return withWorkspace(request, async (ownerId) => {
    const body = await workspaceBody(request, WORKSPACE_MAX_UPLOAD_BYTES * 2);
    const filename = typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename || filename.length > SOURCE_FILENAME_MAX_LENGTH || !isSpreadsheetFilename(filename)) {
      throw new WorkspaceError('Choose a CSV or Excel file.', 400);
    }
    let originalBytes: number | undefined;
    let sheets;
    if (body?.file !== undefined || body?.parser === 'llamaparse') {
      const key = process.env.LLAMA_CLOUD_API_KEY;
      if (!key) return spreadsheetFallback();
      const maxExpiresAt = await workspaceTransaction(async (client) => {
        const session = await lockActiveWorkspace(client, ownerId);
        await checkWorkspaceSourceSlot(client, ownerId, filename);
        return session.maxExpiresAt;
      });
      try {
        const input = readLlamaSpreadsheet(filename, body.file);
        originalBytes = input.bytes.length;
        await reserveSpreadsheetCredits(input.credits, { ownerId, expiresAt: maxExpiresAt });
        sheets = await parseLlamaSpreadsheet(key, input);
      } catch (error) {
        if (error instanceof LlamaSpreadsheetLimitError || (error instanceof WorkspaceError && error.status >= 422)) {
          return spreadsheetFallback(error);
        }
        throw error;
      }
      try { validateWorkspaceSpreadsheet(sheets); }
      catch { return spreadsheetFallback(new WorkspaceError('Could not use the extracted spreadsheet. Try the standard importer.', 422)); }
    } else {
      if (typeof body?.csv !== 'string' || body.csv.includes('\0')) throw new WorkspaceError('Choose a valid CSV or Excel file.', 400);
      if (Buffer.byteLength(body.csv) > WORKSPACE_MAX_UPLOAD_BYTES) {
        throw new WorkspaceError('Use a spreadsheet under 256 KB after conversion.', 413);
      }
      if (typeof body.originalBytes === 'number' && Number.isSafeInteger(body.originalBytes)
        && body.originalBytes > 0 && body.originalBytes <= WORKSPACE_MAX_UPLOAD_BYTES) originalBytes = body.originalBytes;
      try {
        sheets = parseWorkspaceSpreadsheet(body.csv);
        validateWorkspaceSpreadsheet(sheets);
      } catch (error) { throw new WorkspaceError(error instanceof Error ? error.message : 'Could not read the spreadsheet.', 400); }
    }

    const { source, rows, vectorJobs } = await workspaceTransaction(async client => {
      await lockActiveWorkspace(client, ownerId);
      return saveWorkspaceUpload(client, ownerId, filename, sheets, originalBytes);
    });
    waitUntil(Promise.all([publishWorkspace(ownerId, { kind: 'sources', source, origin: workspaceEventOrigin(request) }),
      vectorJobs ? startWorkspaceVectorJobs(vectorJobs) : indexWorkspaceSource(ownerId, source.id, rows)]));
    return workspaceJson(source, 201);
  });
}
