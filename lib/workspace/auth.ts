import { createHash } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins/magic-link';
import { workspacePool } from './db';

function config() {
  const { WORKSPACE_DATABASE_URL, WORKSPACE_AUTH_URL, WORKSPACE_AUTH_SECRET, RESEND_API_KEY, WORKSPACE_EMAIL_FROM } = process.env;
  if (!WORKSPACE_DATABASE_URL || !WORKSPACE_AUTH_URL || !WORKSPACE_AUTH_SECRET || !RESEND_API_KEY || !WORKSPACE_EMAIL_FROM) return null;
  try {
    const url = new URL(WORKSPACE_AUTH_URL);
    if (url.protocol !== 'https:' && (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname))) return null;
    if (WORKSPACE_AUTH_SECRET.length < 32) return null;
    return { url: url.origin, secret: WORKSPACE_AUTH_SECRET, emailKey: RESEND_API_KEY, from: WORKSPACE_EMAIL_FROM };
  } catch {
    return null;
  }
}

function createAuth(settings: NonNullable<ReturnType<typeof config>>) {
  return betterAuth({
    baseURL: settings.url,
    basePath: '/api/workspace/auth',
    secret: settings.secret,
    database: workspacePool(),
    advanced: { cookiePrefix: 'uni_desk_workspace', ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for', 'x-forwarded-for'] } },
    user: { modelName: 'workspace_auth_user' },
    session: { modelName: 'workspace_auth_session' },
    account: { modelName: 'workspace_auth_account' },
    verification: { modelName: 'workspace_auth_verification' },
    rateLimit: { enabled: true, storage: 'database', modelName: 'workspace_auth_rate_limit' },
    plugins: [
      magicLink({
        storeToken: 'hashed',
        expiresIn: 600,
        sendMagicLink: async ({ email, token }) => {
          const addressHash = createHash('sha256').update(email.toLowerCase()).digest('hex');
          const reserved = await workspacePool().query(
            `INSERT INTO workspace_mail_limit (address_hash, sent_at) VALUES ($1, now())
             ON CONFLICT (address_hash) DO UPDATE SET sent_at = now()
             WHERE workspace_mail_limit.sent_at < now() - interval '1 minute'`,
            [addressHash],
          );
          if (!reserved.rowCount) {
            throw new APIError('TOO_MANY_REQUESTS', { message: 'Wait a minute before requesting another link.' });
          }

          const link = new URL('/workspace/sign-in/confirm', settings.url);
          link.searchParams.set('token', token);
          const result = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${settings.emailKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: settings.from,
              to: [email],
              subject: 'Sign in to Uni Desk',
              text: `Open this link in the browser where you want to sign in to Uni Desk. It expires in 10 minutes.\n\n${link.href}`,
            }),
            signal: AbortSignal.timeout(8000),
          }).catch(() => null);
          if (!result?.ok) {
            await workspacePool().query('DELETE FROM workspace_mail_limit WHERE address_hash = $1', [addressHash]);
            throw new APIError('SERVICE_UNAVAILABLE', { message: 'Could not send the link. Try again shortly.' });
          }
        },
      }),
    ],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;
export function workspaceAuth() {
  const settings = config();
  if (!settings) return null;
  auth ??= createAuth(settings);
  return auth;
}

export async function workspaceUser(headers: Headers) {
  const auth = workspaceAuth();
  const session = auth ? await auth.api.getSession({ headers }) : null;
  return session?.user.emailVerified ? session.user : null;
}
