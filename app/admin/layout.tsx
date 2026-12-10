import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAdminSession } from '@/lib/admin-auth';
import { readVerifiedSession } from '@/lib/workspace/database-error.mjs';
import { RedisServiceError } from '@/lib/redis-error';
import { SessionUnavailable } from '@/app/workspace/session-unavailable';
import { AdminDataProvider } from './admin-data';
import AdminShell from './admin-shell';

export const metadata: Metadata = {
  title: 'Super Admin | Uni Desk',
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const verified = await readVerifiedSession(() => verifyAdminSession(cookies().get('admin_token')?.value)).catch(error => {
    if (error instanceof RedisServiceError) return undefined;
    throw error;
  });
  if (verified === undefined) return <SessionUnavailable />;
  if (!verified) redirect('/admin/login');
  return <AdminDataProvider><AdminShell>{children}</AdminShell></AdminDataProvider>;
}
