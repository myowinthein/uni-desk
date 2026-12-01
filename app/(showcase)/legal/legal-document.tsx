import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { isExternalReference } from '@/lib/reference-links';
import { LegalContents } from './legal-contents';
import styles from './legal-document.module.css';

const routesByFilename = {
  'privacy-policy.md': '/legal/privacy',
  'disclaimer.md': '/legal/disclaimer',
} as const;
type LegalFilename = keyof typeof routesByFilename;

function isLegalFilename(value: string): value is LegalFilename {
  return Object.hasOwn(routesByFilename, value);
}

export async function LegalDocument({ file }: { file: LegalFilename }) {
  const markdown = await readFile(join(process.cwd(), 'legal', file), 'utf8');
  const sections = Array.from(markdown.matchAll(/^## (.+)$/gm), match => match[1]);
  const headingId = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const contents = sections.map(title => ({ id: headingId(title), title }));

  return (
    <div className={styles.layout}>
      <LegalContents sections={contents} />
      <article className={styles.document}>
        <Link href="/" className={styles.backLink}>
          <span aria-hidden="true">←</span><span className={styles.backLabel}>Back to Uni Desk</span>
        </Link>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h2: ({ node: _node, children, ...props }) => <>
              {headingId(String(children)) === contents[0]?.id && <LegalContents sections={contents} mobile />}
              <h2 {...props} id={headingId(String(children))} tabIndex={-1}>{children}</h2>
            </>,
            a: ({ node: _node, href, children, ...props }) => {
              if (href && isLegalFilename(href)) {
                return <Link href={routesByFilename[href]}>{children}</Link>;
              }

              return (
                <a {...props} href={href}>
                  {children}
                  {isExternalReference(href, '') && <> <ExternalReferenceIcon /></>}
                </a>
              );
            },
            table: ({ node: _node, ...props }) => (
              <div className={styles.tableScroll} role="region" aria-label="Document table" tabIndex={0}>
                <table {...props} />
              </div>
            ),
          }}
        >
          {markdown}
        </ReactMarkdown>
      </article>
    </div>
  );
}
