import { WORKSPACE_CHAT_SEARCH_MAX_LENGTH, type WorkspaceMessageMatch } from './contracts';
import { workspacePool } from './db';
import { WorkspaceError } from './error';
import { conversationStudentId } from './students';

type SearchScope = { studentId: string } | { staff: true };

export async function searchWorkspaceMessages(workspaceId: string, input: string | null, scope: SearchScope) {
  const query = input?.trim() ?? '';
  if (query.length > WORKSPACE_CHAT_SEARCH_MAX_LENGTH || query.includes('\0')) {
    throw new WorkspaceError('Enter a shorter chat search.', 400);
  }
  if (!query) return [];

  const studentId = 'studentId' in scope ? scope.studentId : null;
  const { rows } = await workspacePool().query<WorkspaceMessageMatch>(
    `SELECT c.id AS "chatId", hit.id AS "messageId",
       (CASE WHEN hit.match_start > 31 THEN '…' ELSE '' END) ||
       substring(hit.body FROM greatest(1, hit.match_start - 30) FOR char_length($3) + 88) ||
       (CASE WHEN char_length(hit.body) >= greatest(1, hit.match_start - 30) + char_length($3) + 88
         THEN '…' ELSE '' END) AS excerpt
     FROM workspace_conversation c
     JOIN LATERAL (
       SELECT m.id, m.body, strpos(lower(m.body), lower($3)) AS match_start
       FROM workspace_message m
       WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id
         AND strpos(lower(m.body), lower($3)) > 0
       ORDER BY m.position DESC LIMIT 1
     ) hit ON true
     WHERE c.workspace_id = $1
       AND ($2::text IS NULL OR ${conversationStudentId} = $2)
       AND ($2 IS NOT NULL OR c.mode IN ('requested', 'human') OR EXISTS (
         SELECT 1 FROM workspace_message m
         WHERE m.workspace_id = c.workspace_id AND m.conversation_id = c.id AND m.role = 'guest'
       ))`,
    [workspaceId, studentId, query],
  );
  return rows;
}
