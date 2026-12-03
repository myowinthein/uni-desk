import type { WorkspaceConversation, WorkspaceLifetimeData, WorkspaceRoster } from './contracts';

export type StudentWorkspaceSync = {
  lifetime: WorkspaceLifetimeData;
  roster?: WorkspaceRoster;
  conversations?: WorkspaceConversation[];
  prompts?: string[];
  selected?: WorkspaceConversation;
};

export async function studentResourceVersion(kind: 'roster' | 'conversations' | 'prompts', data: WorkspaceRoster | WorkspaceConversation[] | string[]) {
  let values: unknown = data;
  if (kind === 'roster') {
    const roster = data as WorkspaceRoster;
    values = [roster.profile.displayName, roster.studentLimit, roster.students.map(({ id, name, program }) => [id, name, program])];
  } else if (kind === 'conversations') {
    values = (data as WorkspaceConversation[]).map(({ id, updatedAt, revision, messageCount }) => [id, updatedAt, revision, messageCount])
      .sort(([a], [b]) => String(a).localeCompare(String(b)));
  }
  const bytes = new TextEncoder().encode(JSON.stringify(values));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
