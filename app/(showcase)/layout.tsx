import type { Metadata } from 'next';
import Link from 'next/link';
import packageInfo from '@/package.json';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { ShowcaseNav } from './showcase-nav';
import styles from './showcase.module.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://uni-desk-showcase.vercel.app'),
};

export default function ShowcaseLayout({ children }: { children: React.ReactNode }) {
  const release = `v${packageInfo.version}`;

  return (
    <div className={`desk-theme ${styles.page}`}>
      <header className={`${styles.wrap} ${styles.header}`}>
        <div className={styles.headerIdentity}>
          <Link href="/" className={styles.brand}>
            <span className="desk-mark" aria-hidden="true" />
            Uni Desk
          </Link>
          <a
            className={styles.release}
            href={`https://github.com/myowinthein/uni-desk/releases/tag/${release}`}
            aria-label={`${release} release notes on GitHub`}
          >
            {release} <ExternalReferenceIcon />
          </a>
        </div>
        <div className={styles.headerActions}>
          <ShowcaseNav />
          <ThemeToggle />
        </div>
      </header>
      <main className={styles.wrap}>{children}</main>
    </div>
  );
}
