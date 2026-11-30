'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import styles from '../not-found.module.css';

export default function NotFoundPage({ href, linkLabel, title }: { href: string; linkLabel: string; title: string }) {
  useEffect(() => {
    // Next.js can render a nested 404 on the client without running the root layout's theme script.
    document.title = title;
    try {
      document.documentElement.classList.toggle('dark', localStorage.getItem('theme') === 'dark');
    } catch {
      // Keep the current appearance if storage is unavailable.
    }
  }, [title]);

  return (
    <main className={styles.page}>
      <div className={styles.content}>
        <p className={styles.code}>404</p>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.description}>Check the web address and try again.</p>
        <Link className={styles.link} href={href}>{linkLabel}</Link>
      </div>
    </main>
  );
}
