// Preserve the APIs' existing UTF-16 length limit in both chat composers.
export const MAX_MESSAGE_LENGTH = 4000;

export function messageTooLong(value: string): boolean {
  return value.trim().length > MAX_MESSAGE_LENGTH;
}
