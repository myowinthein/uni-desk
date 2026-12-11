'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import styles from './showcase.module.css';

export function ShowcaseNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const links = [['/', 'Guide'], ['/developers', 'Developers']];

  useEffect(() => {
    const header = toggle.current?.closest('header');
    if (!header) return;

    const root = document.documentElement;
    const updateHeaderHeight = () => root.style.setProperty('--showcase-header-height', `${header.offsetHeight}px`);

    updateHeaderHeight();
    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(header, { box: 'border-box' });
    return () => {
      observer.disconnect();
      root.style.removeProperty('--showcase-header-height');
    };
  }, []);

  return <div className={styles.headerMenu} data-open={open}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (!open || event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      toggle.current?.focus();
    }}>
    <button ref={toggle} type="button" className={`workspace-button ${styles.menuToggle}`} aria-controls={menuId}
      aria-expanded={open} onClick={() => setOpen(value => !value)}>Menu</button>
    <nav id={menuId} className={styles.headerNav} aria-label="Showcase">
      {links.map(([href, label]) => <Link key={href} href={href} className="page-nav-link" aria-current={pathname === href ? 'page' : undefined}
        onClick={() => {
          if (open && pathname === href) toggle.current?.focus();
          setOpen(false);
        }}>{label}</Link>)}
    </nav>
  </div>;
}

export function ShowcaseFooterNav({ repository }: { repository: string }) {
  const pathname = usePathname();

  return (
    <nav className={styles.footerLinks} aria-label="Footer links">
      <a href={repository}>GitHub <ExternalReferenceIcon /></a>
      <a href={`${repository}/issues/new/choose`}>Report an issue <ExternalReferenceIcon /></a>
      <Link href="/legal/privacy" aria-current={pathname === '/legal/privacy' ? 'page' : undefined}>
        Privacy Notice
      </Link>
      <Link href="/legal/disclaimer" aria-current={pathname === '/legal/disclaimer' ? 'page' : undefined}>
        Disclaimer
      </Link>
      <a href={`${repository}/blob/main/LICENSE`}>MIT License <ExternalReferenceIcon /></a>
    </nav>
  );
}
