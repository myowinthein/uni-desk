import type { NextRequest } from 'next/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { activeWorkspaceMetrics, workspaceDirectory } from '@/lib/workspace/metrics';
import { workspaceFailure, workspaceJson } from '@/lib/workspace/http';
import { guestHandoffKey } from '@/lib/timed-guest-chat';
import { activeGuestIds } from '@/lib/guest-lifetime';
import { LEADS_ALL_KEY, redis, SESSIONS_ACTIVE_KEY, SOURCES_KEY, sessionMetaKey, sessionMessagesKey } from '@/lib/redis';
import type { SessionMessage, SessionMeta, SourceEntry } from '@/lib/types';

async function guestMetrics() {
  const [guests, ids, leads, sources] = await Promise.all([
    activeGuestIds(), redis.zrange<string[]>(SESSIONS_ACTIVE_KEY, 0, -1),
    redis.zrange<string[]>(LEADS_ALL_KEY, 0, -1), redis.get<SourceEntry[]>(SOURCES_KEY),
  ]);
  const metrics = { conversations: 0, people: leads.filter((id) => guests.has(id)).length, sources: sources?.length ?? 0, messages: 0, aiReplies: 0, handoffs: 0 };
  if (!ids.length || !guests.size) return metrics;
  const metadata = await redis.mget<(SessionMeta | null)[]>(...ids.map(sessionMetaKey));
  const active = ids.filter((_, index) => metadata[index] && guests.has(metadata[index]!.guestId));
  metrics.conversations = active.length;
  if (!active.length) return metrics;
  const [histories, handoffs] = await Promise.all([
    redis.mget<(SessionMessage[] | null)[]>(...active.map(sessionMessagesKey)),
    redis.mget<(number | null)[]>(...active.map(guestHandoffKey)),
  ]);
  metrics.handoffs = handoffs.reduce<number>((total, count) => total + (count ?? 0), 0);
  for (const messages of histories) {
    if (!messages) continue;
    metrics.messages += messages.length;
    metrics.aiReplies += messages.filter(({ role }) => role === 'ai').length;
  }
  return metrics;
}

export async function GET(request: NextRequest) {
  if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
  const configured = Boolean(process.env.WORKSPACE_DATABASE_URL);
  try {
    if (request.nextUrl.searchParams.has('directory')) {
      return workspaceJson({ workspaces: configured ? await workspaceDirectory() : [] });
    }
    const [guest, demo, workspaces] = await Promise.all([
      guestMetrics(),
      configured ? activeWorkspaceMetrics() : null,
      configured ? workspaceDirectory() : [],
    ]);
    return workspaceJson({ guest, demo, workspaces });
  } catch (error) {
    return workspaceFailure(error);
  }
}
