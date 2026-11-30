import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { workspaceMetrics } from '@/lib/workspace/data';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!(await verifyAdminToken(request))) return workspaceJson({ error: 'Unauthorized' }, 401);
  if (!process.env.WORKSPACE_DATABASE_URL) return workspaceJson({ configured: false });
  try {
    return workspaceJson({ configured: true, ...await workspaceMetrics() });
  } catch (error) {
    return workspaceFailure(error);
  }
}
