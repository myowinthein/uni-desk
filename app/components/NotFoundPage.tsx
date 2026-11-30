'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import styles from '../not-found.module.css';
import { ThemeSync } from '@/lib/use-theme';

export default function NotFoundPage({ href, linkLabel, title }: { href: string; linkLabel: string; title: string }) {
  useEffect(() => {
    document.title = title;
  }, [title]);

  return (
    <main className={styles.page}>
      <ThemeSync />
      <div className={styles.content}>
        <p className={styles.code}>404</p>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.description}>Check the web address and try again.</p>
        <Link className={styles.link} href={href}>{linkLabel}</Link>
      </div>
    </main>
  );
}
