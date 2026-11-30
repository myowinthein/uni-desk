import type { NextRequest } from 'next/server';
import { getWorkspaceData } from '@/lib/workspace/data';
import { withWorkspace, workspaceJson } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (ownerId, email) => workspaceJson(await getWorkspaceData(ownerId, email)));
}
