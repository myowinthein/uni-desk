'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import { PendingButton } from '@/app/components/PendingButton';
import { WorkspaceSwitcher } from './workspace-switcher';
import { useAdminData } from './admin-data';

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const admin = useAdminData();
  const [logoutError, setLogoutError] = useState<string>();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(undefined);
    try {
      const response = await fetch('/api/admin/logout', { method: 'POST' });
      if (!response.ok && response.status !== 401) throw new Error('Logout failed');
      admin.leave();
    } catch {
      setLogoutError('Could not confirm that you signed out. Try again.');
    } finally {
      setLoggingOut(false);
    }
  }

  if (pathname === '/admin/workspaces') return <>{children}</>;

  return <DeskShell staff navigation={
    <DeskNavigation label="Admin navigation" home="/admin" workspaceSections={{ collapseOnMobile: true }} links={[
      { href: '/admin', label: 'Dashboard', current: pathname === '/admin' },
      { href: '/admin/sources', label: 'Sources', current: pathname === '/admin/sources' },
      { href: '/admin/settings', label: 'Settings', current: pathname === '/admin/settings' },
    ]} actions={<>
      <WorkspaceSwitcher compact fromDashboard={pathname === '/admin'} />
      <PendingButton onClick={handleLogout} pending={loggingOut} pendingLabel="Signing out…" className="staff-button admin-sign-out">
        Log out
      </PendingButton>
    </>} />
  }>
    {logoutError && <p className="admin-action-error" role="alert">{logoutError}</p>}
    {children}
  </DeskShell>;
}
