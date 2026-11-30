import type { Metadata } from 'next';
import NotFoundPage from './components/NotFoundPage';

export const metadata = {
  title: 'Page not found | Uni Desk',
} satisfies Metadata;

export default function NotFound() {
  return <NotFoundPage />;
}
