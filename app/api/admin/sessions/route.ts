import type { NextRequest } from 'next/server';
import { redis, SESSIONS_ACTIVE_KEY, sessionModeKey, sessionMetaKey, leadKey } from '@/lib/redis';
import { activeGuestExpiry, activeGuestIds } from '@/lib/guest-lifetime';
import { verifyAdminToken } from '@/lib/admin-auth';
import { UUID_RE } from '@/lib/uuid';
import { workspaceJson } from '@/lib/workspace/http';
import type { SessionMode, SessionMeta, LeadData } from '@/lib/types';

type LeadFields = Omit<LeadData, 'guestId' | 'submittedAt'>;
const emptyLead: LeadFields = { name: '', email: '', phone: '', country: '', educationLevel: '', programOfInterest: '', intendedIntake: '' };
const leadFields = (lead: LeadData): LeadFields =>
  Object.fromEntries(Object.keys(emptyLead).map(key => [key, lead[key as keyof LeadFields]])) as LeadFields;

async function readSession(id: string) {
  const [score, meta, storedMode] = await Promise.all([
    redis.zscore(SESSIONS_ACTIVE_KEY, id),
    redis.get<SessionMeta>(sessionMetaKey(id)),
    redis.get<SessionMode>(sessionModeKey(id)),
  ]);
  if (score === null || !meta?.guestId) return null;
  if (await activeGuestExpiry(meta.guestId) === null) return null;
  const lead = await redis.get<LeadData>(leadKey(meta.guestId));
  return {
    id, guestId: meta.guestId, title: meta.title ?? '', mode: storedMode ?? 'ai',
    createdAt: meta.createdAt, lastActiveAt: new Date(score).toISOString(),
    ...(lead ? leadFields(lead) : emptyLead),
  };
}

export async function GET(request: NextRequest) {
  if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
  const query = request.nextUrl.searchParams;
  const id = query.get('id');
  if (id !== null) return UUID_RE.test(id) ? workspaceJson(await readSession(id)) : workspaceJson({ error: 'Invalid conversation.' }, 400);
  const queueOnly = query.get('view') === 'queue';
  const activeOnly = queueOnly || query.has('active');
  const index = await redis.zrange(SESSIONS_ACTIVE_KEY, 0, -1, { rev: true, withScores: true }) as (string | number)[];
  const indexed = index.filter((_, i) => i % 2 === 0) as string[];
  if (!indexed.length) return workspaceJson(queueOnly ? { waiting: 0, ids: [] } : []);

  // Queue counts read modes first and only resolve ownership for waiting conversations.
  const modesRead = redis.pipeline();
  const metaRead = redis.pipeline();
  for (const id of indexed) {
    modesRead.get<SessionMode>(sessionModeKey(id));
    if (!queueOnly) metaRead.get<SessionMeta>(sessionMetaKey(id));
  }
  const [modes, metas, activeGuests] = await Promise.all([
    modesRead.exec() as Promise<(SessionMode | null)[]>,
    queueOnly ? null : metaRead.exec() as Promise<(SessionMeta | null)[]>,
    activeOnly ? activeGuestIds() : null,
  ]);
  if (queueOnly) {
    const requested = indexed.filter((_, i) => modes[i] === 'requested');
    if (!requested.length) return workspaceJson({ waiting: 0, ids: [] });
    for (const id of requested) metaRead.get<SessionMeta>(sessionMetaKey(id));
    const owners = await metaRead.exec() as (SessionMeta | null)[];
    const ids = requested.filter((_, index) => activeGuests?.has(owners[index]?.guestId ?? ''));
    return workspaceJson({ waiting: ids.length, ids });
  }

  const active = activeGuests ?? (metas?.some(meta => meta?.guestMaxExpiresAt) ? await activeGuestIds() : null);
  const sessions = indexed.flatMap((id, i) => {
    const meta = metas?.[i];
    const guestId = meta?.guestId ?? '';
    if ((activeOnly || meta?.guestMaxExpiresAt) && !active?.has(guestId)) return [];
    const score = Number(index[i * 2 + 1]);
    return [{ id, guestId, title: meta?.title ?? '', mode: modes[i] ?? 'ai',
      createdAt: meta?.createdAt ?? '', lastActiveAt: score ? new Date(score).toISOString() : '' }];
  });

  const ids = [...new Set(sessions.map(session => session.guestId).filter(Boolean))];
  const profiles = new Map<string, LeadFields>();
  if (ids.length) {
    const batch = redis.pipeline();
    for (const id of ids) batch.get<LeadData>(leadKey(id));
    const entries = await batch.exec() as (LeadData | null)[];
    ids.forEach((id, index) => { if (entries[index]) profiles.set(id, leadFields(entries[index]!)); });
  }
  return workspaceJson(sessions.map(session => ({ ...session, ...(profiles.get(session.guestId) ?? emptyLead) })));
}
