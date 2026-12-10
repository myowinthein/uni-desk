import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { adminPasskeyConfig } from '@/lib/admin-passkey-config';
import { AdminLoginForm } from './login-form';

export const metadata: Metadata = {
  title: 'Super Admin sign-in | Uni Desk',
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  return <AdminLoginForm passkeysConfigured={Boolean(adminPasskeyConfig(headers().get('host')))} />;
}
