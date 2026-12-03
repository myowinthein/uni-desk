import { getWorkspaceRoster, listWorkspaceConversations } from './data';
import { workspacePool } from './db';
import { WorkspaceError } from './error';
import { activeWorkspaceMetrics } from './metrics';
import { workspaceModelState } from './model';
import { listWorkspaceSources } from './sources';
import { studentWorkspaceLifetime } from './student-defaults';
import { conversationStudentId } from './students';
import type { StaffDashboardData, StaffPanels, StaffSection, StaffWaitingChat, StaffWorkspaceHeader } from './staff-contracts';

export async function getStaffWorkspaceHeader(ownerId: string): Promise<StaffWorkspaceHeader> {
  const { rows: [row] } = await workspacePool().query<{ displayName: string | null; expiresAt: Date; maxExpiresAt: Date; waiting: number }>(
    `SELECT p.display_name AS "displayName", t.expires_at AS "expiresAt", t.max_expires_at AS "maxExpiresAt",
       (SELECT count(*)::int FROM workspace_conversation c WHERE c.workspace_id = t.owner_id AND c.mode = 'requested') AS waiting
     FROM workspace_temporary_session t LEFT JOIN workspace_profile p ON p.owner_id = t.owner_id
     WHERE t.owner_id = $1 AND t.expires_at > clock_timestamp()`, [ownerId],
  );
  if (!row) throw new WorkspaceError('This workspace is no longer available.', 404);
  return { workspaceKey: ownerId, displayName: row.displayName, waiting: row.waiting, lifetime: studentWorkspaceLifetime(row) };
}

async function getStaffDashboard(ownerId: string): Promise<StaffDashboardData> {
  const pool = workspacePool();
  const [metrics, roster, { rows: [sourceCount] }, { rows: requests }] = await Promise.all([
    activeWorkspaceMetrics(ownerId),
    getWorkspaceRoster(ownerId),
    pool.query<{ count: number }>('SELECT count(*)::int AS count FROM workspace_source WHERE workspace_id = $1', [ownerId]),
    pool.query<Omit<StaffWaitingChat, 'studentName' | 'requestedAt'> & { requestedAt: Date }>(
      `SELECT c.id, ${conversationStudentId} AS "studentId", c.title,
         COALESCE((to_jsonb(c)->>'staff_requested_at')::timestamptz, c.updated_at) AS "requestedAt"
       FROM workspace_conversation c WHERE c.workspace_id = $1 AND c.mode = 'requested'
       ORDER BY "requestedAt", c.id LIMIT 5`, [ownerId],
    ),
  ]);
  const names = new Map(roster.students.map(student => [student.id, student.name]));
  return { metrics, studentCount: roster.students.length, sourceCount: sourceCount.count,
    waiting: requests.map(request => ({ ...request, requestedAt: request.requestedAt.toISOString(),
      studentName: names.get(request.studentId) ?? 'Unknown student' })) };
}

export const staffPanelReaders: { [Section in StaffSection]: (ownerId: string) => Promise<StaffPanels[Section]> } = {
  dashboard: getStaffDashboard,
  chats: async ownerId => {
    const [conversations, roster] = await Promise.all([listWorkspaceConversations(ownerId, undefined, { staffOnly: true }), getWorkspaceRoster(ownerId)]);
    return { conversations, studentNames: Object.fromEntries(roster.students.map(student => [student.id, student.name])) };
  },
  students: getWorkspaceRoster,
  sources: async ownerId => ({ sources: await listWorkspaceSources(ownerId), pdfUploadsEnabled: Boolean(process.env.LLAMA_CLOUD_API_KEY),
    websiteImportsEnabled: Boolean(process.env.FIRECRAWL_API_KEY) }),
  settings: async ownerId => ({ model: await workspaceModelState(ownerId) }),
};
