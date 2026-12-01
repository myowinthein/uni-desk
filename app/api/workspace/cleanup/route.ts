import { cleanupExpiredGuests } from '@/lib/timed-guest-chat';
import { timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { cleanupTemporaryWorkspaces } from '@/lib/workspace/temporary';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const expected = process.env.CRON_SECRET;
  const actual = request.headers.get('authorization') ?? '';
  const target = `Bearer ${expected}`;
  const provided = Buffer.from(actual);
  const required = Buffer.from(target);
  if (!expected || provided.length !== required.length || !timingSafeEqual(provided, required)) {
    return workspaceJson({ error: 'Unauthorized' }, 401);
  }
  try {
    const [result, expiredGuests] = await Promise.all([
      process.env.WORKSPACE_DATABASE_URL ? cleanupTemporaryWorkspaces(100) : { removed: 0, failed: 0, more: false },
      cleanupExpiredGuests(),
    ]);
    return workspaceJson({ ...result, expiredGuests }, result.failed > 0 || result.more || expiredGuests === 100 ? 503 : 200);
  } catch (error) { return workspaceFailure(error); }
}
