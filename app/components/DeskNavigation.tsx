import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';

export type DeskLink = { href: string; label: string; current?: boolean };

export function DeskNavigation({ staff = false, home, links, viewSwitch, label, actions, session, brandInSidebar = false }: {
  staff?: boolean;
  home: string;
  links: DeskLink[];
  viewSwitch?: Omit<DeskLink, 'current'>;
  label?: string;
  actions?: ReactNode;
  session?: ReactNode;
  brandInSidebar?: boolean;
}) {
  const items = links.map(({ href, label, current }) => (
    <Link key={href} href={href} className={staff ? undefined : 'nav-link'} aria-current={current ? 'page' : undefined}>
      {label}
    </Link>
  ));
  return (
    <nav className={staff ? 'staff-nav desk-nav' : 'app-nav desk-nav'} aria-label={label ?? (staff ? 'Staff navigation' : 'Student navigation')}>
      {!brandInSidebar && <Link href={home} className={staff ? 'staff-brand' : 'nav-link desk-nav-home'}>
        <span className="desk-mark" aria-hidden="true" />
        <span>Uni Desk{staff && <small> Staff</small>}</span>
      </Link>}
      <div className="desk-nav-actions">
        {staff ? <div className="staff-nav-links">{items}</div> : items}
        {viewSwitch && <Link href={viewSwitch.href} className="workspace-button desk-view-switch">{viewSwitch.label}</Link>}
        {actions}
        <ThemeToggle />
      </div>
      {session && <div className="desk-nav-session">{session}</div>}
    </nav>
  );
}
