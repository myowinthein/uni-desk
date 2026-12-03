'use client';

import { Suspense } from 'react';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useSearchParams } from 'next/navigation';
import { WorkspaceStaff } from '@/app/workspace/staff/workspace-staff';
import { UUID_RE } from '@/lib/uuid';
import { WorkspaceSwitcher } from '../workspace-switcher';
import Link from 'next/link';

function WorkspaceSupport() {
  const id = useSearchParams().get('workspace');
  if (!id || !UUID_RE.test(id)) return (
    <main className="desk-theme staff-page">
      <h1>View a workspace</h1>
      <WorkspaceSwitcher />
      <Link href="/admin">Back to platform dashboard</Link>
    </main>
  );
  return <WorkspaceStaff key={id} workspaceId={id} />;
}


export default function WorkspaceSupportPage() {
  return <Suspense fallback={<RouteLoading>Opening workspace…</RouteLoading>}><WorkspaceSupport /></Suspense>;
}
