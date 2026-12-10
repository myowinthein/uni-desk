import { NextRequest, NextResponse } from 'next/server';
import { redis, SOURCES_KEY } from '@/lib/redis';
import { deleteSourceVectors } from '@/lib/vector';
import { verifyAdminToken } from '@/lib/admin-auth';
import { sourceSheetsKey } from '@/lib/source-catalog';
import type { SourceEntry } from '@/lib/types';
import { adminAuthorizationFailure } from '@/lib/workspace/http';

export async function GET(req: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(req));
  if (authorization) return authorization;
  const sources = (await redis.get<SourceEntry[]>(SOURCES_KEY)) ?? [];
  return NextResponse.json({ total: sources.length });
}

export async function POST(req: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(req));
  if (authorization) return authorization;

  const sources = (await redis.get<SourceEntry[]>(SOURCES_KEY)) ?? [];
  if (sources.length === 0) return NextResponse.json({ cleared: 0 });

  await Promise.all([
    redis.del(SOURCES_KEY),
    ...sources.map((s) => deleteSourceVectors(s.id, s.chunkCount)),
    ...sources.filter(source => source.parsed).map(source => redis.del(sourceSheetsKey(source.id))),
  ]);

  return NextResponse.json({ cleared: sources.length });
}
