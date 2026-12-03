import type { NextRequest } from 'next/server';
import { websiteImportAction, websiteImportStatus } from '@/lib/website-import';
import { withWorkspace } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export function GET(request: NextRequest) {
  return withWorkspace(request, (ownerId, _email, expiresAt) => websiteImportStatus({ ownerId, expiresAt }));
}

export function POST(request: NextRequest) {
  return withWorkspace(request, (ownerId, _email, expiresAt) => websiteImportAction(request, { ownerId, expiresAt }));
}
