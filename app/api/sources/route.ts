import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { listPlatformSources } from '@/lib/source-catalog';
import { savePlatformSource } from '@/lib/source-catalog-admin';
import { CATALOG_MAX_SPREADSHEET_REQUEST_BYTES, SOURCE_FILENAME_MAX_LENGTH } from '@/lib/workspace/contracts';
import { parseWorkspaceSpreadsheet } from '@/lib/workspace/spreadsheet';
import { isSpreadsheetFilename, LlamaSpreadsheetLimitError, parseLlamaSpreadsheet, readLlamaSpreadsheet } from '@/lib/workspace/llama-spreadsheet';
import { reserveSpreadsheetCredits } from '@/lib/workspace/spreadsheet-budget';
import { adminAuthorizationFailure, spreadsheetFallback, WorkspaceError, workspaceBody, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  try {
    const response = workspaceJson(await listPlatformSources());
    if (process.env.LLAMA_CLOUD_API_KEY) response.headers.set('X-Uni-Desk-Spreadsheet-Parser', 'available');
    if (process.env.FIRECRAWL_API_KEY) response.headers.set('X-Uni-Desk-Website-Importer', 'available');
    return response;
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(req: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(req));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(req)) return workspaceJson({ error: 'Open Uni Desk before changing sources.' }, 403);
  try {
    const body = await workspaceBody(req, CATALOG_MAX_SPREADSHEET_REQUEST_BYTES);
    const filename = typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename || filename.length > SOURCE_FILENAME_MAX_LENGTH || !isSpreadsheetFilename(filename)) {
      return workspaceJson({ error: 'Choose a CSV or Excel file.' }, 400);
    }

    if (body?.file !== undefined || body?.parser === 'llamaparse') {
      const key = process.env.LLAMA_CLOUD_API_KEY;
      if (!key) return spreadsheetFallback();
      if ((await listPlatformSources()).some(source => source.filename === filename)) {
        return workspaceJson({ error: 'A source with this filename already exists.' }, 409);
      }
      let sheets;
      try {
        const input = readLlamaSpreadsheet(filename, body.file);
        await reserveSpreadsheetCredits(input.credits);
        sheets = await parseLlamaSpreadsheet(key, input);
      } catch (error) {
        if (error instanceof LlamaSpreadsheetLimitError || (error instanceof WorkspaceError && error.status >= 422)) {
          return spreadsheetFallback(error);
        }
        throw error;
      }
      const source = await savePlatformSource(filename, sheets);
      return workspaceJson(body.response === 'changes' ? source : await listPlatformSources());
    }

    if (typeof body?.csv !== 'string' || !body.csv.trim() || body.csv.includes('\0')) {
      return workspaceJson({ error: 'Choose a CSV or Excel file with data.' }, 400);
    }
    let sheets;
    try {
      sheets = parseWorkspaceSpreadsheet(body.csv, Infinity);
    } catch (error) {
      return workspaceJson({ error: error instanceof Error ? error.message : 'Could not read this spreadsheet.' }, 400);
    }
    const source = await savePlatformSource(filename, sheets);
    return workspaceJson(body?.response === 'changes' ? source : await listPlatformSources());
  } catch (error) {
    return workspaceFailure(error);
  }
}
