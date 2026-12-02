import { createHash } from 'node:crypto';

export function adminPasskeyConfig(host: string | null) {
  const username = process.env.ADMIN_USERNAME;
  const rawOrigin = process.env.ADMIN_PASSKEY_ORIGIN;
  if (!username || !rawOrigin) return null;
  try {
    const origin = new URL(rawOrigin);
    if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost')) return null;
    if (host !== origin.host) return null;
    const account = createHash('sha256').update(JSON.stringify([origin.origin, username])).digest('hex');
    return { username, origin, account, key: `admin:passkeys:${account}` };
  } catch {
    return null;
  }
}
