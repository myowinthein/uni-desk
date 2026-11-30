import type { Metadata } from 'next';
import { LegalDocument } from '../legal-document';

export const metadata: Metadata = {
  title: 'Education and AI Demo Disclaimer | Uni Desk',
  alternates: { canonical: '/legal/disclaimer' },
};

export default function DisclaimerPage() {
  return <LegalDocument file="disclaimer.md" />;
}
