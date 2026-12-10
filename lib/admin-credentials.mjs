import { createHash } from 'node:crypto';
import { argon2id, hash } from 'argon2';
import { commonAdminPasswordHashes } from './admin-common-password-hashes.mjs';

/** @param {string} password */
export function hashAdminPassword(password) {
  return hash(password, { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

/** @param {string} password @param {string} username */
export function isCommonAdminPassword(password, username) {
  const candidate = password.trim().toLowerCase();
  return !candidate || candidate === username.toLowerCase()
    || commonAdminPasswordHashes.has(createHash('sha256').update(candidate).digest('hex'));
}
