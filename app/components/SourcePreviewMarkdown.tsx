'use client';

import { lazy, Suspense } from 'react';
import { RouteLoading } from './RouteLoading';

const ReferenceMarkdown = lazy(() => import('./ReferenceMarkdown').then(module => ({ default: module.ReferenceMarkdown })));

export function SourcePreviewMarkdown({ children }: { children: string }) {
  return <Suspense fallback={<RouteLoading>Loading preview…</RouteLoading>}>
    <ReferenceMarkdown sourcePreview>{children}</ReferenceMarkdown>
  </Suspense>;
}
