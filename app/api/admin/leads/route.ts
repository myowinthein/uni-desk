import { NextRequest, NextResponse } from 'next/server';
import { workspaceJson } from '@/lib/workspace/http';
import { redis, leadKey, LEADS_ALL_KEY, guestSessionsKey } from '@/lib/redis';
import { activeGuestIds } from '@/lib/guest-lifetime';
import { verifyAdminToken } from '@/lib/admin-auth';
import { LEAD_SORT_KEYS } from '@/lib/leads-csv';
import type { LeadData } from '@/lib/types';

export async function GET(req: NextRequest) {
  if (!await verifyAdminToken(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const parsedPage = parseInt(searchParams.get('page') ?? '1');
  const parsedLimit = parseInt(searchParams.get('limit') ?? '20');
  const page = Math.max(1, isNaN(parsedPage) ? 1 : parsedPage);
  const limit = Math.min(100, Math.max(1, isNaN(parsedLimit) ? 20 : parsedLimit));
  const rawSort = searchParams.get('sort') ?? 'submittedAt';
  const sort: keyof LeadData = LEAD_SORT_KEYS.includes(rawSort as keyof LeadData)
    ? (rawSort as keyof LeadData)
    : 'submittedAt';
  const order = searchParams.get('order') ?? 'desc';
  const search = (searchParams.get('search') ?? '').trim().toLowerCase();

  const activeOnly = searchParams.has('active');
  const exporting = activeOnly && searchParams.get('export') === '1';
  // Active guests are the smaller candidate set and may include visitors without profiles yet.
  const guestIds = activeOnly ? [...await activeGuestIds()] : await redis.zrange<string[]>(LEADS_ALL_KEY, 0, -1, { rev: true });
  if (!guestIds || guestIds.length === 0) {
    return workspaceJson({ leads: [], total: 0, page, totalPages: 0 });
  }

  // Batch fetch all lead records
  const pipeline = redis.pipeline();
  for (const gid of guestIds) pipeline.get(leadKey(gid));
  const results = await pipeline.exec();
  let leads = (results as (LeadData | null)[]).filter((l): l is LeadData => l !== null);

  if (!activeOnly && leads.some(({ temporary }) => temporary)) {
    const active = await activeGuestIds();
    leads = leads.filter(({ guestId, temporary }) => !temporary || active.has(guestId));
  }

  // Search filter
  if (search) {
    leads = leads.filter(
      (l) =>
        l.name.toLowerCase().includes(search) ||
        l.email.toLowerCase().includes(search) ||
        l.country.toLowerCase().includes(search) ||
        l.programOfInterest.toLowerCase().includes(search)
    );
  }

  // Sort
  leads.sort((a, b) => {
    const av = String(a[sort] ?? '');
    const bv = String(b[sort] ?? '');
    return order === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
  });

  const total = leads.length;
  const totalPages = Math.ceil(total / limit);
  const paginated = exporting ? leads : leads.slice((page - 1) * limit, page * limit);
  if (activeOnly && !exporting && paginated.length) {
    const chats = redis.pipeline();
    for (const lead of paginated) chats.zrange(guestSessionsKey(lead.guestId), 0, 0, { rev: true });
    const recent = await chats.exec() as string[][];
    return workspaceJson({
      leads: paginated.map((lead, index) => ({ ...lead, latestChatId: recent[index]?.[0] ?? null })),
      total, page, totalPages,
    });
  }
  return workspaceJson({ leads: paginated, total, page, totalPages });
}
