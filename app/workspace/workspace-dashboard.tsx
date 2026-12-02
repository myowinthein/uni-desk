import Link from 'next/link';
import { DeskMetrics } from '@/app/components/DeskMetrics';
import { PendingButton } from '@/app/components/PendingButton';
import { RouteLoading } from '@/app/components/RouteLoading';
import { formatRelativeTime } from '@/lib/format';
import type { WorkspaceConversation, WorkspaceMetrics, WorkspaceStudent } from '@/lib/workspace/contracts';
import { WorkspacePage } from './workspace-page';

export function WorkspaceDashboard({ name, conversations, students, metrics, metricsError, refreshing, onRefresh, href }: {
  name?: string;
  conversations: WorkspaceConversation[];
  students: ReadonlyMap<string, WorkspaceStudent>;
  metrics: WorkspaceMetrics | null;
  metricsError: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  href: (view: string, conversationId: string | null) => string;
}) {
  const waiting = conversations.filter(({ mode }) => mode === 'requested')
    .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
  return (
    <WorkspacePage title="Workspace dashboard" description={name}
      action={<PendingButton className="workspace-button" pending={refreshing} pendingLabel="Refreshing…" onClick={onRefresh}>Refresh</PendingButton>}>
      <section className="workspace-page-section workspace-card desk-dashboard-attention" aria-labelledby="workspace-waiting">
        <div className="workspace-heading-row">
          <h2 id="workspace-waiting">Needs attention{waiting.length > 0 && ` · ${waiting.length.toLocaleString()}`}</h2>
          <Link href={href('chats', waiting[0]?.id ?? null)}>Open inbox</Link>
        </div>
        {waiting.length ? (
          <div className="workspace-table desk-dashboard-table" role="region" aria-label="Chats waiting for staff" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Conversation</th><th scope="col">Student</th><th scope="col">Last activity</th></tr></thead>
              <tbody>{waiting.slice(0, 5).map(conversation => (
                <tr key={conversation.id}>
                  <th scope="row"><Link href={href('chats', conversation.id)}>{conversation.title || 'Untitled chat'}</Link></th>
                  <td>{students.get(conversation.studentId)?.name || 'Unknown student'}</td>
                  <td><time dateTime={conversation.updatedAt} title={new Date(conversation.updatedAt).toLocaleString()}>
                    {formatRelativeTime(conversation.updatedAt)}
                  </time></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="workspace-muted">No chats waiting for staff.</p>}
      </section>
      <section className="workspace-page-section" aria-labelledby="workspace-activity">
        <h2 id="workspace-activity">This session</h2>
        {metrics && <DeskMetrics items={[
          ['Conversations', metrics.conversations], ['AI replies', metrics.aiReplies], ['Staff takeovers', metrics.handoffs],
        ]} />}
        {!metrics && !metricsError && <RouteLoading>Loading activity…</RouteLoading>}
        {metricsError && <p className="workspace-error" role="alert">Could not refresh session activity. Use Refresh to try again.</p>}
        <div className="desk-dashboard-links">
          <Link href={href('students', null)}>Students</Link>
          <Link href={href('sources', null)}>Sources</Link>
        </div>
      </section>
    </WorkspacePage>
  );
}
