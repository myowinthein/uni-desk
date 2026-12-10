import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { RedisServiceError } from '@/lib/redis-error';
import { adminPasskeyAccount, adminPasskeyConfig } from '@/lib/admin-passkey-config';
import { issueAdminSession } from '@/lib/admin-login';
import { authenticateSuperAdmin } from '@/lib/admin-password';
import { findSuperAdmin } from '@/lib/super-admin';
import { adminPasskeys, findAdminPasskey, advanceAdminPasskey, removeAdminPasskey, registerAdminPasskey, type AdminPasskey } from '@/lib/super-admin-passkeys';
import { redis } from '@/lib/redis';
import { adminAuthorizationFailure, workspaceBody, WorkspaceError, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

const cookie = 'uni_desk_passkey';
const cookiePath = '/api/admin/passkeys';
type Ceremony = 'register' | 'sign-in';
type Challenge = { value: string; ceremony: Ceremony; admin?: string };

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function adminBinding(request: NextRequest) {
  return hash(request.cookies.get('admin_token')?.value ?? '');
}

async function saveChallenge(request: NextRequest, account: string, challenge: Challenge, options: unknown) {
  const id = randomBytes(32).toString('hex');
  await redis.set(`admin:challenge:${account}:${id}`, challenge, { ex: 180 });
  const response = workspaceJson(options);
  response.cookies.set(cookie, id, {
    httpOnly: true, sameSite: 'strict', secure: request.nextUrl.protocol === 'https:' || process.env.VERCEL === '1',
    path: cookiePath, maxAge: 180,
  });
  return response;
}

async function takeChallenge(request: NextRequest, account: string, ceremony: Ceremony) {
  const id = request.cookies.get(cookie)?.value ?? '';
  if (!/^[a-f0-9]{64}$/.test(id)) throw new WorkspaceError('Start again to get a new passkey challenge.', 400);
  const challenge = await redis.getdel<Challenge>(`admin:challenge:${account}:${id}`).catch(error => {
    if (error instanceof RedisServiceError) throw new WorkspaceError('Could not verify the passkey challenge. Start again to get a new one.', 503);
    throw error;
  });
  if (challenge?.ceremony !== ceremony || (ceremony === 'register' && challenge.admin !== adminBinding(request))) {
    throw new WorkspaceError('Start again to get a new passkey challenge.', 400);
  }
  return challenge.value;
}

export async function GET(request: NextRequest) {
  const authorization = await adminAuthorizationFailure(verifyAdminToken(request));
  if (authorization) return authorization;
  const config = adminPasskeyConfig(request.headers.get('host'));
  if (!config) return workspaceJson({ configured: false, keys: [] });
  try {
    const admin = await findSuperAdmin();
    if (!admin) return workspaceJson({ error: 'Unauthorized' }, 401);
    const keys = await adminPasskeys(admin.id, config.origin.origin);
    return workspaceJson({ configured: true, keys: keys.map(({ id, createdAt }) => ({ id, createdAt })) });
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to use a passkey.' }, 403);
  const config = adminPasskeyConfig(request.headers.get('host'));
  if (!config) return workspaceJson({ error: 'Passkeys are unavailable at this address. Sign in with your password.' }, 503);
  const { origin } = config;
  try {
    const admin = await findSuperAdmin();
    if (!admin) return workspaceJson({ error: 'Admin sign-in is unavailable.' }, 503);
    const { id: adminId, username } = admin;
    const account = adminPasskeyAccount(origin, adminId);
    const body = await workspaceBody(request, 48_000);
    const action = body?.action;
    if (action === 'sign-in-options') {
      if (!(await adminPasskeys(adminId, origin.origin)).length) return workspaceJson({ error: 'Sign in with your password to set up a passkey.' }, 404);
      const options = await generateAuthenticationOptions({ rpID: origin.hostname, userVerification: 'required', timeout: 90_000 });
      return await saveChallenge(request, account, { value: options.challenge, ceremony: 'sign-in' }, options);
    }
    if (action === 'sign-in') {
      const expectedChallenge = await takeChallenge(request, account, 'sign-in');
      const response = body?.response as AuthenticationResponseJSON | undefined;
      const credential = typeof response?.id === 'string' ? await findAdminPasskey(adminId, origin.origin, response.id) : null;
      const userHandle = response?.response?.userHandle;
      if (!credential || !response || (userHandle && userHandle !== credential.userHandle)) {
        return workspaceJson({ error: 'Could not verify the passkey.' }, 401);
      }
      const verified = await verifyAuthenticationResponse({
        response, expectedChallenge, expectedRPID: origin.hostname, expectedOrigin: origin.origin,
        requireUserVerification: true,
        credential: { ...credential, publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64url')) },
      }).catch(() => null);
      if (!verified?.verified) return workspaceJson({ error: 'Could not verify the passkey.' }, 401);
      const changed = await advanceAdminPasskey(adminId, origin.origin, credential.id, credential.counter, verified.authenticationInfo.newCounter);
      return changed ? await issueAdminSession(request, admin) : workspaceJson({ error: 'The passkey changed. Try signing in again.' }, 409);
    }

    if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
    if (action === 'remove') {
      if (typeof body?.id !== 'string') return workspaceJson({ error: 'Passkey not found.' }, 404);
      if (!await removeAdminPasskey(adminId, origin.origin, body.id)) return workspaceJson({ error: 'Passkey not found.' }, 404);
      return workspaceJson({ ok: true });
    }
    if (action === 'register-options') {
      if (typeof body?.password !== 'string' || !await authenticateSuperAdmin(username, body.password)) {
        return workspaceJson({ error: 'Enter your current admin password.', field: 'password' }, 403);
      }
      const keys = await adminPasskeys(adminId, origin.origin);
      if (keys.length >= 8) return workspaceJson({ error: 'Remove a passkey before adding another.' }, 409);
      const options = await generateRegistrationOptions({
        rpName: 'Uni Desk', rpID: origin.hostname, userName: username,
        userID: new Uint8Array(Buffer.from(adminId.replaceAll('-', ''), 'hex')),
        attestationType: 'none',
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        excludeCredentials: keys.map(({ id, transports }) => ({ id, transports })),
        timeout: 90_000,
      });
      return await saveChallenge(request, account, { value: options.challenge, ceremony: 'register', admin: adminBinding(request) }, options);
    }
    if (action === 'register') {
      const expectedChallenge = await takeChallenge(request, account, 'register');
      const result = await verifyRegistrationResponse({
        response: body?.response as RegistrationResponseJSON,
        expectedChallenge, expectedRPID: origin.hostname, expectedOrigin: origin.origin, requireUserVerification: true,
      }).catch(() => null);
      if (!result?.verified || !result.registrationInfo) return workspaceJson({ error: 'Could not register this passkey.' }, 400);
      const { credential } = result.registrationInfo;
      const saved: AdminPasskey = {
        id: credential.id, counter: credential.counter, transports: credential.transports ?? [],
        userHandle: Buffer.from(adminId.replaceAll('-', ''), 'hex').toString('base64url'),
        publicKey: Buffer.from(credential.publicKey).toString('base64url'), createdAt: new Date().toISOString(),
      };
      const created = await registerAdminPasskey(adminId, origin.origin, saved);
      return created ? workspaceJson({ ok: true }, 201) : workspaceJson({ error: 'This passkey already exists or all slots are filled.' }, 409);
    }
    return workspaceJson({ error: 'Unknown passkey action.' }, 400);
  } catch (error) { return workspaceFailure(error); }
}
