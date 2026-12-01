import type { NextRequest } from 'next/server';
import { withWorkspace, workspaceJson } from '@/lib/workspace/http';
import { activeWorkspaceMetrics } from '@/lib/workspace/metrics';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return withWorkspace(request, async (id) => workspaceJson(await activeWorkspaceMetrics(id)));
}
