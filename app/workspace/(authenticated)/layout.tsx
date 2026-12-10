import { requireWorkspaceSession } from '../request-session';
import { SessionUnavailable } from '../session-unavailable';

export default async function AuthenticatedWorkspaceLayout({ children }: { children: React.ReactNode }) {
  return await requireWorkspaceSession() ? children : <SessionUnavailable />;
}
