import { createHash } from 'node:crypto';

export function adminPasskeyConfig(host: string | null) {
  const rawOrigin = process.env.ADMIN_PASSKEY_ORIGIN;
  if (!rawOrigin) return null;
  try {
    const origin = new URL(rawOrigin);
    if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost')) return null;
    if (host !== origin.host) return null;
    return { origin };
  } catch {
    return null;
  }
}

export function adminPasskeyAccount(origin: URL, adminId: string) {
  return createHash('sha256').update(JSON.stringify([origin.origin, adminId])).digest('hex');
}
