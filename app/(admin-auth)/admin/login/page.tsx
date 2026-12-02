import { headers } from 'next/headers';
import { adminPasskeyConfig } from '@/lib/admin-passkey-config';
import { AdminLoginForm } from './login-form';

export default function AdminLoginPage() {
  return <AdminLoginForm passkeysConfigured={Boolean(adminPasskeyConfig(headers().get('host')))} />;
}
