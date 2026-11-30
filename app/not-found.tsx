import type { Metadata } from 'next';
import NotFoundPage from './components/NotFoundPage';

export const metadata = {
  title: 'Page not found | 24edu',
} satisfies Metadata;

export default function NotFound() {
  return <NotFoundPage href="/chat" linkLabel="Go to chat" title={metadata.title} />;
}
