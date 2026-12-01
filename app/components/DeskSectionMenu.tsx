'use client';

import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import type { DeskLink } from './DeskNavigation';

export function DeskSectionMenu({ links, home, title, actions, waiting = 0 }: {
  links: DeskLink[];
  home?: string;
  title: string;
  actions?: ReactNode;
  waiting?: number;
}) {
  const [open, setOpen] = useState(false);
  const contentId = useId();

  return (
    <aside className="desk-section-menu" data-open={open} aria-label={title}>
      <div className="desk-section-menu-heading">
        {home ? <Link href={home} className="conversation-sidebar-brand" onClick={() => setOpen(false)}>
          <span className="desk-mark" aria-hidden="true" />Uni Desk
        </Link> : <span className="desk-section-menu-title">{title}</span>}
        <button type="button" className="staff-button desk-menu-toggle" aria-controls={contentId}
          aria-expanded={open} onClick={() => setOpen(value => !value)}>
          {open ? 'Close menu' : 'Open menu'}
        </button>
      </div>
      <div id={contentId} className="desk-section-menu-content">
        <nav aria-label={title}>
          {links.map(({ href, label, current }) => <Link key={href} href={href}
            aria-current={current ? 'page' : undefined} onClick={() => setOpen(false)}>
            {label}
            {label === 'Chats' && waiting > 0 && <span className="staff-status" data-mode="requested">
              {waiting}<span className="sr-only"> waiting for staff</span>
            </span>}
          </Link>)}
        </nav>
        {actions && <div className="desk-section-menu-actions">{actions}</div>}
      </div>
    </aside>
  );
}
