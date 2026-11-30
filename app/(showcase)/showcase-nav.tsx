'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './showcase.module.css';

export function ShowcaseNav() {
  const pathname = usePathname();

  return (
    <nav className={styles.headerNav} aria-label="Showcase">
      <Link href="/" aria-current={pathname === '/' ? 'page' : undefined}>For users</Link>
      <Link href="/developers" aria-current={pathname === '/developers' ? 'page' : undefined}>For developers</Link>
    </nav>
  );
}
