import { WorkspaceEntry } from './workspace-entry';

export default function WorkspacePage({ searchParams }: { searchParams: { chat?: string } }) {
  return <WorkspaceEntry view="student" chat={searchParams.chat} />;
}
