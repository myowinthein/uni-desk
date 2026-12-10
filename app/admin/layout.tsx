import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAdminSession } from '@/lib/admin-auth';
import { readVerifiedSession } from '@/lib/workspace/database-error.mjs';
import { SessionUnavailable } from '@/app/workspace/session-unavailable';
import { AdminDataProvider } from './admin-data';
import AdminShell from './admin-shell';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const verified = await readVerifiedSession(() => verifyAdminSession(cookies().get('admin_token')?.value));
  if (verified === undefined) return <SessionUnavailable />;
  if (!verified) redirect('/admin/login');
  return <AdminDataProvider><AdminShell>{children}</AdminShell></AdminDataProvider>;
}
