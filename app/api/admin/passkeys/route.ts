import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransportFuture, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { verifyAdminToken } from '@/lib/admin-auth';
import { issueAdminSession, validAdminPassword } from '@/lib/admin-login';
import { redis } from '@/lib/redis';
import { workspaceBody, WorkspaceError, workspaceFailure, workspaceJson, workspaceSameOrigin } from '@/lib/workspace/http';

const cookie = 'uni_desk_passkey';
const cookiePath = '/api/admin/passkeys';
type Ceremony = 'register' | 'sign-in';
type Challenge = { value: string; ceremony: Ceremony; admin?: string };
type SavedKey = { id: string; publicKey: string; counter: number; transports?: AuthenticatorTransportFuture[]; createdAt: string };

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function configuration(request: NextRequest) {
  const username = process.env.ADMIN_USERNAME;
  const rawOrigin = process.env.ADMIN_PASSKEY_ORIGIN;
  if (!username || !rawOrigin) return null;
  try {
    const origin = new URL(rawOrigin);
    if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === 'localhost')) return null;
    if (request.headers.get('host') !== origin.host) return null;
    const account = hash(JSON.stringify([origin.origin, username]));
    return { username, origin, account, key: `admin:passkeys:${account}` };
  } catch { return null; }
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
  const challenge = await redis.getdel<Challenge>(`admin:challenge:${account}:${id}`);
  if (challenge?.ceremony !== ceremony || (ceremony === 'register' && challenge.admin !== adminBinding(request))) {
    throw new WorkspaceError('Start again to get a new passkey challenge.', 400);
  }
  return challenge.value;
}

export async function GET(request: NextRequest) {
  if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
  const config = configuration(request);
  if (!config) return workspaceJson({ configured: false, keys: [] });
  try {
    const keys = (await redis.hvals(config.key)) as SavedKey[];
    return workspaceJson({ configured: true, keys: keys.map(({ id, createdAt }) => ({ id, createdAt })) });
  } catch (error) { return workspaceFailure(error); }
}

export async function POST(request: NextRequest) {
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk to use a passkey.' }, 403);
  const config = configuration(request);
  if (!config) return workspaceJson({ error: 'Passkeys are unavailable at this address. Sign in with your password.' }, 503);
  const { username, origin, account, key } = config;
  try {
    const body = await workspaceBody(request, 48_000);
    const action = body?.action;
    if (action === 'sign-in-options') {
      if (!await redis.hlen(key)) return workspaceJson({ error: 'Sign in with your password to set up a passkey.' }, 404);
      const options = await generateAuthenticationOptions({ rpID: origin.hostname, userVerification: 'required', timeout: 90_000 });
      return saveChallenge(request, account, { value: options.challenge, ceremony: 'sign-in' }, options);
    }
    if (action === 'sign-in') {
      const expectedChallenge = await takeChallenge(request, account, 'sign-in');
      const response = body?.response as AuthenticationResponseJSON | undefined;
      const credential = typeof response?.id === 'string' ? await redis.hget<SavedKey>(key, response.id) : null;
      const userHandle = response?.response?.userHandle;
      if (!credential || !response || (userHandle && userHandle !== Buffer.from(account, 'hex').toString('base64url'))) {
        return workspaceJson({ error: 'Could not verify the passkey.' }, 401);
      }
      const verified = await verifyAuthenticationResponse({
        response, expectedChallenge, expectedRPID: origin.hostname, expectedOrigin: origin.origin,
        requireUserVerification: true,
        credential: { ...credential, publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64url')) },
      }).catch(() => null);
      if (!verified?.verified) return workspaceJson({ error: 'Could not verify the passkey.' }, 401);
      const changed = await redis.eval<[string, number, number], number>(
        `local current = redis.call('HGET', KEYS[1], ARGV[1])
         if not current then return 0 end
         local key = cjson.decode(current)
         if key.counter ~= tonumber(ARGV[2]) then return 0 end
         key.counter = tonumber(ARGV[3])
         redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(key))
         return 1`,
        [key], [credential.id, credential.counter, verified.authenticationInfo.newCounter],
      );
      return changed ? issueAdminSession(request, username) : workspaceJson({ error: 'The passkey changed. Try signing in again.' }, 409);
    }

    if (!await verifyAdminToken(request)) return workspaceJson({ error: 'Unauthorized' }, 401);
    if (action === 'register-options' || action === 'remove') {
      if (typeof body?.password !== 'string' || !validAdminPassword(username, body.password)) {
        return workspaceJson({ error: 'Enter your current admin password.' }, 403);
      }
    }
    if (action === 'remove') {
      if (typeof body?.id !== 'string') return workspaceJson({ error: 'Passkey not found.' }, 404);
      await redis.hdel(key, body.id);
      return workspaceJson({ ok: true });
    }
    if (action === 'register-options') {
      const keys = (await redis.hvals(key)) as SavedKey[];
      if (keys.length >= 8) return workspaceJson({ error: 'Remove a passkey before adding another.' }, 409);
      const options = await generateRegistrationOptions({
        rpName: 'Uni Desk', rpID: origin.hostname, userName: username,
        userID: new Uint8Array(Buffer.from(account, 'hex')),
        attestationType: 'none',
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        excludeCredentials: keys.map(({ id, transports }) => ({ id, transports })),
        timeout: 90_000,
      });
      return saveChallenge(request, account, { value: options.challenge, ceremony: 'register', admin: adminBinding(request) }, options);
    }
    if (action === 'register') {
      const expectedChallenge = await takeChallenge(request, account, 'register');
      const result = await verifyRegistrationResponse({
        response: body?.response as RegistrationResponseJSON,
        expectedChallenge, expectedRPID: origin.hostname, expectedOrigin: origin.origin, requireUserVerification: true,
      }).catch(() => null);
      if (!result?.verified || !result.registrationInfo) return workspaceJson({ error: 'Could not register this passkey.' }, 400);
      const { credential } = result.registrationInfo;
      const saved: SavedKey = {
        id: credential.id, counter: credential.counter, transports: credential.transports,
        publicKey: Buffer.from(credential.publicKey).toString('base64url'), createdAt: new Date().toISOString(),
      };
      const created = await redis.eval<[string, string], number>(
        `if redis.call('HLEN', KEYS[1]) >= 8 then return 0 end
         return redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2])`,
        [key], [saved.id, JSON.stringify(saved)],
      );
      return created ? workspaceJson({ ok: true }, 201) : workspaceJson({ error: 'This passkey already exists or all slots are filled.' }, 409);
    }
    return workspaceJson({ error: 'Unknown passkey action.' }, 400);
  } catch (error) { return workspaceFailure(error); }
}
