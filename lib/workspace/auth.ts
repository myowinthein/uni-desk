import { temporarySession } from './temporary';

export async function workspaceUser(headers: Headers) {
  return temporarySession(headers);
}
