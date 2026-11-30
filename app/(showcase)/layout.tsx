import type { Metadata } from 'next';
import packageInfo from '@/package.json';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { ShowcaseNav } from './showcase-nav';
import styles from './showcase.module.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://uni-desk-showcase.vercel.app'),
};

const repository = 'https://github.com/myowinthein/uni-desk';

export default function ShowcaseLayout({ children }: { children: React.ReactNode }) {
  const release = `v${packageInfo.version}`;

  return (
    <div className={`desk-theme ${styles.page}`}>
      <header className={`${styles.wrap} ${styles.header}`}>
        <div className={styles.brand}>
          <span className="desk-mark" aria-hidden="true" />
          Uni Desk
        </div>
        <div className={styles.headerActions}>
          <ShowcaseNav />
          <div className={styles.headerTools}>
            <ThemeToggle />
            <a
              className={styles.release}
              href={`${repository}/releases/tag/${release}`}
              aria-label={`${release} release notes on GitHub`}
            >
              {release} <ExternalReferenceIcon />
            </a>
          </div>
        </div>
      </header>
      <main className={styles.wrap}>{children}</main>
      <footer className={`${styles.wrap} ${styles.footer}`}>
        <nav aria-label="Footer">
          <a href={`${repository}/issues/new/choose`}>Report an issue <ExternalReferenceIcon /></a>
          <a href={`${repository}/blob/main/legal/privacy-policy.md`}>Privacy Notice <ExternalReferenceIcon /></a>
          <a href={`${repository}/blob/main/legal/disclaimer.md`}>Disclaimer <ExternalReferenceIcon /></a>
          <a href={repository}>GitHub <ExternalReferenceIcon /></a>
        </nav>
      </footer>
    </div>
  );
}
