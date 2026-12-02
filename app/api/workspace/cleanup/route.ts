import { cleanupExpiredGuests } from '@/lib/timed-guest-chat';
import { timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { cleanupTemporaryWorkspaces } from '@/lib/workspace/temporary';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';
import { workspaceVectorIndex } from '@/lib/workspace/vector-index.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function checkVectorIndex() {
  try {
    const index = workspaceVectorIndex();
    if (!index) {
      console.warn('Daily Vector read skipped: index is not configured.');
      return;
    }
    await index.range({ cursor: '0', limit: 1, includeData: false, includeMetadata: false, includeVectors: false });
    console.info('Daily Vector read succeeded.');
  } catch {
    console.warn('Daily Vector read failed.');
  }
}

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
    const [cleanup] = await Promise.allSettled([
      Promise.all([
        process.env.WORKSPACE_DATABASE_URL ? cleanupTemporaryWorkspaces(100) : { removed: 0, failed: 0, more: false },
        cleanupExpiredGuests(),
      ]),
      checkVectorIndex(),
    ]);
    if (cleanup.status === 'rejected') throw cleanup.reason;
    const [result, expiredGuests] = cleanup.value;
    return workspaceJson({ ...result, expiredGuests }, result.failed > 0 || result.more || expiredGuests === 100 ? 503 : 200);
  } catch (error) { return workspaceFailure(error); }
}
