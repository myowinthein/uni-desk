import type { Metadata } from 'next';
import { LegalDocument } from '../legal-document';

export const metadata: Metadata = {
  title: 'Privacy Notice | Uni Desk',
  alternates: { canonical: '/legal/privacy' },
};

export default function PrivacyPage() {
  return <LegalDocument file="privacy-policy.md" />;
}
