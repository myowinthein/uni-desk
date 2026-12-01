'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import styles from './showcase.module.css';

export function ShowcaseNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const links = [['/', 'Guide'], ['/developers', 'Developers'], ['/chat', 'Guest chat'], ['/workspace', 'Workspace'], ['/admin', 'Admin']];

  return <div className={styles.headerMenu} data-open={open}>
    <button type="button" className={`workspace-button ${styles.menuToggle}`} aria-controls={menuId}
      aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? 'Close menu' : 'Menu'}</button>
    <nav id={menuId} className={styles.headerNav} aria-label="Showcase">
      {links.map(([href, label]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}
        onClick={() => setOpen(false)}>{label}</Link>)}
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
