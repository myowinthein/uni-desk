import { WorkspaceEntry } from '../workspace-entry';

export default function WorkspaceStaffPage({ searchParams }: { searchParams: { chat?: string } }) {
  return <WorkspaceEntry view="staff" chat={searchParams.chat} />;
}
