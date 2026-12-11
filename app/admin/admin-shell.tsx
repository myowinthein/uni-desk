'use client';

import { useState, useTransition, type MouseEvent, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import { PendingButton } from '@/app/components/PendingButton';
import { RouteLoading } from '@/app/components/RouteLoading';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { WorkspaceSwitcher } from './workspace-switcher';
import { useAdminData } from './admin-data';

const sections = [
  { href: '/admin', label: 'Dashboard', title: 'Platform dashboard' },
  { href: '/admin/sources', label: 'Sources', title: 'Sources' },
  { href: '/admin/settings', label: 'Settings', title: 'Settings' },
] as const;

type AdminSection = (typeof sections)[number];

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const admin = useAdminData();
  const [logoutError, setLogoutError] = useState<string>();
  const [loggingOut, setLoggingOut] = useState(false);
  const [destination, setDestination] = useState<AdminSection>();
  const [navigating, startNavigation] = useTransition();
  const pendingSection = navigating && destination?.href !== pathname ? destination : undefined;

  function openSection(event: MouseEvent<HTMLAnchorElement>, section: AdminSection) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (pendingSection?.href === section.href || (!pendingSection && pathname === section.href)) return;
    setDestination(section);
    startNavigation(() => router.push(section.href));
  }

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
      setLoggingOut(false);
    }
  }

  if (pathname === '/admin/workspaces') return <>{children}</>;

  return <DeskShell staff navigation={
    <DeskNavigation label="Admin navigation" home="/admin" onHomeClick={event => openSection(event, sections[0])}
      workspaceSections={{ collapseOnMobile: true }} links={sections.map(section => ({
        href: section.href, label: section.label, current: pathname === section.href,
        pending: pendingSection === section, prefetch: pathname !== section.href,
        onClick: event => openSection(event, section),
      }))} actions={<>
      <WorkspaceSwitcher compact fromDashboard={pathname === '/admin'} />
      <PendingButton onClick={handleLogout} pending={loggingOut} pendingLabel="Signing out…" className="staff-button admin-sign-out">
        Log out
      </PendingButton>
    </>} />
  }>
    {logoutError && <p className="admin-action-error" role="alert">{logoutError}</p>}
    {pendingSection && <WorkspacePage title={pendingSection.title}>
      <div className="admin-route-pending">
        <RouteLoading>{`Loading ${pendingSection.label.toLowerCase()}…`}</RouteLoading>
      </div>
    </WorkspacePage>}
    <div className="admin-route-content" hidden={Boolean(pendingSection)}>{children}</div>
  </DeskShell>;
}
