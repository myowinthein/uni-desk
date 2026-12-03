import Link from 'next/link';
import { DeskMetrics } from '@/app/components/DeskMetrics';
import { PendingButton } from '@/app/components/PendingButton';
import type { MouseEventHandler } from 'react';
import { formatRelativeTime } from '@/lib/format';
import type { StaffDashboardData } from '@/lib/workspace/staff-contracts';
import { WorkspacePage } from './workspace-page';

export function WorkspaceDashboard({ name, data, waitingCount, refreshing, onRefresh, chatHref, onChatClick }: {
  name?: string;
  data: StaffDashboardData;
  waitingCount: number;
  refreshing: boolean;
  onRefresh: () => void;
  chatHref: (conversationId: string) => string;
  onChatClick: MouseEventHandler<HTMLAnchorElement>;
}) {
  const { metrics, studentCount, sourceCount, waiting } = data;
  return (
    <WorkspacePage title="Workspace dashboard" description={name}
      action={<PendingButton className="workspace-button" pending={refreshing} pendingLabel="Refreshing…" onClick={onRefresh}>Refresh</PendingButton>}>
      <section className="workspace-page-section workspace-dashboard-totals" aria-labelledby="workspace-activity">
        <h2 id="workspace-activity">This session</h2>
        <DeskMetrics items={[
          ['Conversations', metrics.conversations],
          ['Demo students', studentCount],
          ['Sources', sourceCount],
          ['Messages', metrics.messages],
          ['AI replies', metrics.aiReplies],
          ['Staff takeovers', metrics.handoffs],
        ]} />
      </section>
      <section className="workspace-page-section" aria-labelledby="workspace-waiting">
        <h2 id="workspace-waiting">Needs attention{waitingCount > 0 && ` · ${waitingCount.toLocaleString()}`}</h2>
        {waiting.length ? (
          <div className="workspace-table desk-dashboard-table" role="region" aria-label="Chats waiting for staff" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Conversation</th><th scope="col">Student</th><th scope="col">Waiting since</th></tr></thead>
              <tbody>{waiting.map(conversation => (
                <tr key={conversation.id}>
                  <th scope="row"><Link href={chatHref(conversation.id)} onClick={onChatClick}>{conversation.title || 'Untitled chat'}</Link></th>
                  <td>{conversation.studentName}</td>
                  <td><time dateTime={conversation.requestedAt} title={new Date(conversation.requestedAt).toLocaleString()}>
                    {formatRelativeTime(conversation.requestedAt)}
                  </time></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="workspace-muted">No chats waiting for staff.</p>}
      </section>
    </WorkspacePage>
  );
}
