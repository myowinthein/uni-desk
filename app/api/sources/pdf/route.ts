import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { listPlatformSources } from '@/lib/source-catalog';
import { savePlatformSource } from '@/lib/source-catalog-admin';
import { isWorkspacePdf, SOURCE_FILENAME_MAX_LENGTH, WORKSPACE_MAX_PDF_BYTES } from '@/lib/workspace/contracts';
import { adminAuthorizationFailure, workspaceBody, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';
import { reserveCatalogPdfPages } from '@/lib/workspace/pdf-budget';
import { parseWorkspacePdf, readWorkspacePdf } from '@/lib/workspace/pdf';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk before changing sources.' }, 403);
  const apiKey = process.env.LLAMA_CLOUD_API_KEY;
  if (!apiKey) return workspaceJson({ error: 'PDF uploads are unavailable right now. Try again later.' }, 503);
  try {
    const body = await workspaceBody(request, Math.ceil(WORKSPACE_MAX_PDF_BYTES / 3) * 4 + 4096);
    const filename = typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename || filename.length > SOURCE_FILENAME_MAX_LENGTH || !isWorkspacePdf(filename)) {
      return workspaceJson({ error: 'Choose a valid PDF filename.' }, 400);
    }
    if ((await listPlatformSources()).some(source => source.filename === filename)) {
      return workspaceJson({ error: 'A source with this filename already exists.' }, 409);
    }
    const { bytes, pageCount } = await readWorkspacePdf(body?.file);
    const reservation = await reserveCatalogPdfPages(pageCount);
    if (reservation === 0) return workspaceJson({ error: 'PDF imports have reached the monthly limit. Try again next month.' }, 429);
    if (reservation !== 1) return workspaceJson({ error: 'PDF uploads are temporarily unavailable. Try again later.' }, 503);

    const sheets = await parseWorkspacePdf(apiKey, bytes, pageCount);
    return workspaceJson(await savePlatformSource(filename, sheets, pageCount), 201);
  } catch (error) {
    return workspaceFailure(error);
  }
}
