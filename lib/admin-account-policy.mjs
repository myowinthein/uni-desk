export const MIN_ADMIN_PASSWORD_LENGTH = 15;
export const MAX_ADMIN_PASSWORD_LENGTH = 128;
export const MAX_ADMIN_USERNAME_LENGTH = 200;

/** @param {string} username */
export function isValidAdminUsername(username) {
  return Boolean(username) && Array.from(username).length <= MAX_ADMIN_USERNAME_LENGTH && !/[\u0000-\u001f\u007f]/.test(username);
}

/** @param {string} password */
export function adminPasswordLengthError(password) {
  const length = Array.from(password).length;
  if (length < MIN_ADMIN_PASSWORD_LENGTH) return `Use at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`;
  if (length > MAX_ADMIN_PASSWORD_LENGTH) return `Use no more than ${MAX_ADMIN_PASSWORD_LENGTH} characters.`;
}
