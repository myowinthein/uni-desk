import { workspaceJson } from '@/lib/workspace/http';

export async function POST() {
  return workspaceJson({ error: 'Open a temporary Education Workspace. Email sign-in is no longer offered.' }, 410);
}
