'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import styles from '../not-found.module.css';

const recoveryPath = /^\/(admin|chat|workspace)(?:\/|$)/;
const recoveryScript = `document.currentScript.parentElement.setAttribute(
  'data-recovery-area', location.pathname.match(${recoveryPath})?.[1] || 'public'
);`;

export default function NotFoundPage() {
  const area = usePathname()?.match(recoveryPath)?.[1] || 'public';

  useEffect(() => {
    document.title = area === 'admin' ? 'Page not found | Uni Desk Admin' : 'Page not found | Uni Desk';
  }, [area]);

  return (
    <main
      className={styles.page}
      data-recovery-area={area}
      suppressHydrationWarning
    >
      {/* The static 404 is shared by all areas. Select its link before hydration. */}
      <script dangerouslySetInnerHTML={{ __html: recoveryScript }} />
      <div className={styles.content}>
        <p className={styles.code}>404</p>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.description}>Check the web address and try again.</p>
        <Link className={`${styles.link} ${styles.publicLink}`} href="/">Back to Uni Desk</Link>
        <Link className={`${styles.link} ${styles.chatLink}`} href="/chat">Go to chat</Link>
        <Link className={`${styles.link} ${styles.adminLink}`} href="/admin">Back to admin</Link>
        <Link className={`${styles.link} ${styles.workspaceLink}`} href="/workspace">Back to workspace</Link>
      </div>
    </main>
  );
}
