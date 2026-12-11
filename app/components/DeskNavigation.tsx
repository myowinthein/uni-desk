import Link from 'next/link';
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { DeskNavDisclosure } from './DeskNavDisclosure';
import { DeskViewSwitch } from './DeskViewSwitch';

export type DeskLink = {
  href: string;
  label: string;
  current?: boolean;
  pending?: boolean;
  prefetch?: boolean;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

export function DeskNavigation({ staff = false, home, onHomeClick, links, viewSwitch, label, actions, session, workspaceSections, sessionControl, brandInSidebar = false }: {
  staff?: boolean;
  home: string;
  onHomeClick?: DeskLink['onClick'];
  links: DeskLink[];
  viewSwitch?: ComponentProps<typeof DeskViewSwitch>;
  label?: string;
  actions?: ReactNode;
  session?: ReactNode;
  workspaceSections?: { collapseOnMobile: boolean; waiting?: number };
  sessionControl?: ReactNode;
  brandInSidebar?: boolean;
}) {
  const waiting = workspaceSections?.waiting ?? 0;
  const waitingBadge = waiting > 0 && <span className="staff-status desk-nav-waiting" data-mode="requested">
    {waiting}<span className="sr-only"> waiting for staff</span>
  </span>;
  const renderLinks = (close?: () => void) => links.map(({ href, label, current, pending, prefetch, onClick }) => (
    <Link key={href} href={href} className={staff ? 'page-nav-link' : 'nav-link page-nav-link'} aria-current={current ? 'page' : undefined}
      aria-busy={pending || undefined} prefetch={prefetch ?? (close || onClick ? false : undefined)}
      onClick={event => { close?.(); onClick?.(event); }}>
      {label}
      {label === 'Chats' && waitingBadge}
    </Link>
  ));
  return (
    <nav className={`${staff ? 'staff-nav' : 'app-nav'} desk-nav${workspaceSections ? ' desk-workspace-nav' : ''}`}
      aria-label={label ?? (staff ? 'Staff navigation' : 'Student navigation')}>
      {!brandInSidebar && <Link href={home} onClick={onHomeClick} className={staff ? 'staff-brand' : 'nav-link desk-nav-home'}>
        <span className="desk-mark" aria-hidden="true" />
        <span>Uni Desk{staff && <small> Staff</small>}</span>
      </Link>}
      {workspaceSections && <div className="desk-nav-sections">
        <div className="desk-nav-section-links" data-collapse={workspaceSections.collapseOnMobile || undefined}>{renderLinks()}</div>
        {workspaceSections.collapseOnMobile && <DeskNavDisclosure className="desk-nav-sections-menu" label={<>Sections{waitingBadge}</>}>
          {renderLinks}
        </DeskNavDisclosure>}
      </div>}
      <div className="desk-nav-actions">
        {!workspaceSections && (staff ? <div className="staff-nav-links">{renderLinks()}</div> : renderLinks())}
        {sessionControl}
        {actions}
        {viewSwitch && <DeskViewSwitch {...viewSwitch} />}
        <ThemeToggle />
      </div>
      {session && <div className="desk-nav-session">{session}</div>}
    </nav>
  );
}
