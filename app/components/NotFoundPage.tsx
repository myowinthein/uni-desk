'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import styles from '../not-found.module.css';

const adminPath = /^\/admin(?:\/|$)/;
const recoveryScript = `document.currentScript.parentElement.toggleAttribute(
  'data-admin-recovery', ${adminPath}.test(location.pathname)
);`;

export default function NotFoundPage() {
  const isAdmin = adminPath.test(usePathname());

  useEffect(() => {
    document.title = isAdmin ? 'Page not found | Uni Desk Admin' : 'Page not found | Uni Desk';
  }, [isAdmin]);

  return (
    <main
      className={styles.page}
      ref={(page) => { page?.toggleAttribute('data-admin-recovery', isAdmin); }}
      suppressHydrationWarning
    >
      {/* The static 404 is shared by both areas. Select its link before hydration. */}
      <script dangerouslySetInnerHTML={{ __html: recoveryScript }} />
      <div className={styles.content}>
        <p className={styles.code}>404</p>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.description}>Check the web address and try again.</p>
        <Link className={`${styles.link} ${styles.publicLink}`} href="/chat">Go to chat</Link>
        <Link className={`${styles.link} ${styles.adminLink}`} href="/admin">Back to admin</Link>
      </div>
    </main>
  );
}
