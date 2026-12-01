'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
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
