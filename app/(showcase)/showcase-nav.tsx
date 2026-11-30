'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './showcase.module.css';

export function ShowcaseNav() {
  const pathname = usePathname();

  return (
    <nav className={styles.headerNav} aria-label="Showcase">
      <Link href="/guide" aria-current={pathname === '/guide' ? 'page' : undefined}>For users</Link>
      <Link href="/developers" aria-current={pathname === '/developers' ? 'page' : undefined}>For developers</Link>
    </nav>
  );
}
