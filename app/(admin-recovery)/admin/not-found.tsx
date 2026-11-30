import type { Metadata } from 'next';
import NotFoundPage from '@/app/components/NotFoundPage';

export const metadata = {
  title: 'Page not found | Uni Desk Admin',
} satisfies Metadata;

export default function AdminNotFound() {
  return <NotFoundPage href="/admin" linkLabel="Back to admin" title={metadata.title} />;
}
