export const PROFILE_NAME_LIMIT = 80;
export const PROFILE_PROGRAM_LIMIT = 120;

export function organizationNameKey(name: string) {
  return name.trim().toLowerCase();
}

export function profileNameError(value: string, requiredMessage = 'Enter a display name.') {
  const name = value.trim();
  if (!name) return requiredMessage;
  if (name.length > PROFILE_NAME_LIMIT) return `Use ${PROFILE_NAME_LIMIT} characters or fewer.`;
}

export function profileProgramError(value: string) {
  if (value.trim().length > PROFILE_PROGRAM_LIMIT) return `Use ${PROFILE_PROGRAM_LIMIT} characters or fewer.`;
}
