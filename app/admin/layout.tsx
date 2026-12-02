import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAdminSession } from '@/lib/admin-auth';
import AdminShell from './admin-shell';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!await verifyAdminSession(cookies().get('admin_token')?.value)) redirect('/admin/login');
  return <AdminShell>{children}</AdminShell>;
}
