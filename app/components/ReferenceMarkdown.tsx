'use client';

import { memo, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { isExternalReference } from '@/lib/reference-links';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';

// Keep external references alongside a conversation. Source previews display
// extracted text without loading external images or following links.
export const ReferenceMarkdown = memo(function ReferenceMarkdown({ children, sourcePreview = false }: {
  children: string; sourcePreview?: boolean;
}) {
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);

  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml={sourcePreview}
      disallowedElements={sourcePreview ? ['a', 'img'] : undefined} unwrapDisallowed={sourcePreview} components={{
      table: ({ node: _node, ...props }) => (
        <div className="md-table-scroll" role="region" aria-label="Table" tabIndex={0}>
          <table {...props} />
        </div>
      ),
      a: ({ node: _node, children: label, href, ...props }) => {
        const external = isExternalReference(href, origin);
        return (
          <a {...props} href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>
            {label}
            {external && <> <ExternalReferenceIcon /></>}
          </a>
        );
      },
    }}>{children}</ReactMarkdown>
  );
});
