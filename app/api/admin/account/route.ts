import type { NextRequest } from 'next/server';
import { adminSessionAccount, verifyAdminToken } from '@/lib/admin-auth';
import { issueAdminSession } from '@/lib/admin-login';
import { hashAdminPassword, isCommonAdminPassword, verifyAdminPasswordHash } from '@/lib/admin-password';
import { adminPasswordLengthError, MAX_ADMIN_USERNAME_LENGTH } from '@/lib/admin-account-policy.mjs';
import type { SuperAdmin } from '@/lib/super-admin';
import { workspaceTransaction } from '@/lib/workspace/db';
import { WorkspaceDatabaseError } from '@/lib/workspace/database-error.mjs';
import { RedisServiceError } from '@/lib/redis-error';
import { workspaceBody, workspaceFailure, workspaceJson, workspaceSameOrigin, WorkspaceError } from '@/lib/workspace/http';

export const dynamic = 'force-dynamic';

class AccountError extends WorkspaceError {
  constructor(message: string, status: number, readonly field?: string) { super(message, status); }
}

async function accountForRequest(request: NextRequest) {
  if (!await verifyAdminToken(request)) throw new AccountError('Sign in to manage your account.', 401);
  const admin = await adminSessionAccount(request.cookies.get('admin_token')?.value);
  if (!admin) throw new AccountError('Sign in to manage your account.', 401);
  return admin;
}

function failure(error: unknown) {
  if (error instanceof AccountError) return workspaceJson({ error: error.message, field: error.field }, error.status);
  if (error instanceof WorkspaceDatabaseError || error instanceof RedisServiceError) return workspaceFailure(error);
  if (error instanceof WorkspaceError) return workspaceJson({ error: error.message }, error.status);
  return workspaceJson({ error: 'Account settings are temporarily unavailable. Try again.' }, 503);
}

export async function GET(request: NextRequest) {
  try {
    const admin = await accountForRequest(request);
    return workspaceJson({ username: admin.username });
  } catch (error) { return failure(error); }
}

export async function PUT(request: NextRequest) {
  if (!workspaceSameOrigin(request)) return workspaceJson({ error: 'Open Uni Desk before changing your account.' }, 403);
  try {
    const sessionAdmin = await accountForRequest(request);
    const body = await workspaceBody(request, 16_384);
    const action = body?.action;
    if (!body || (action !== 'username' && action !== 'password' && action !== 'sessions')) {
      throw new AccountError('Choose an account action.', 400);
    }
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    if (action === 'username' && (!username || Array.from(username).length > MAX_ADMIN_USERNAME_LENGTH || /[\u0000-\u001f\u007f]/.test(username))) {
      throw new AccountError(`Use a username of 1–${MAX_ADMIN_USERNAME_LENGTH} characters.`, 400, 'username');
    }
    if (action === 'password') {
      if (!currentPassword) throw new AccountError('Enter your current password.', 400, 'currentPassword');
      const lengthError = adminPasswordLengthError(newPassword);
      if (lengthError) throw new AccountError(lengthError, 400, 'newPassword');
      if (newPassword !== body.confirmPassword) throw new AccountError('The new passwords do not match.', 400, 'confirmPassword');
      if (newPassword === currentPassword) throw new AccountError('Choose a different password.', 400, 'newPassword');
    }

    return await workspaceTransaction(async client => {
      const { rows: [current] } = await client.query<SuperAdmin & { password_hash: string }>(
        `SELECT id, username, password_hash, session_version AS "sessionVersion" FROM super_admins
         WHERE id = $1 AND enabled = true FOR UPDATE`, [sessionAdmin.id],
      );
      if (!current || current.sessionVersion !== sessionAdmin.sessionVersion) {
        throw new AccountError('Your account changed. Sign in again to continue.', 401);
      }
      if (action === 'username') {
        if (username === current.username) throw new AccountError('Enter a different username.', 400, 'username');
        await client.query('UPDATE super_admins SET username = $1, updated_at = now() WHERE id = $2', [username, current.id]);
        return workspaceJson({ ok: true, username });
      }
      if (action === 'password' && !await verifyAdminPasswordHash(current.password_hash, currentPassword)) {
        throw new AccountError('Your current password is incorrect.', 403, 'currentPassword');
      }
      if (action === 'password' && isCommonAdminPassword(newPassword, current.username)) {
        throw new AccountError('Choose a harder-to-guess password, such as a unique passphrase.', 400, 'newPassword');
      }
      const passwordHash = action === 'password' ? await hashAdminPassword(newPassword) : current.password_hash;
      const { rows: [updated] } = await client.query<SuperAdmin>(
        `UPDATE super_admins SET password_hash = $1, session_version = session_version + 1, updated_at = now()
         WHERE id = $2 RETURNING id, username, session_version AS "sessionVersion"`,
        [passwordHash, current.id],
      );
      // Store the replacement token before committing the change. A Redis failure rolls back PostgreSQL.
      return issueAdminSession(request, updated, { ok: true, username: updated.username });
    });
  } catch (error) { return failure(error); }
}
