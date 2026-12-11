import { UNTITLED_CHAT } from '@/lib/chat-title';
import { profileNameError, profileProgramError } from '@/lib/profile-fields';
import { UUID_RE } from '@/lib/uuid';
import { PRIMARY_STUDENT_ID, WORKSPACE_MAX_CONVERSATIONS, WORKSPACE_MAX_STUDENTS, type WorkspaceStudent } from './contracts';
import { workspacePool, workspaceTransaction, type WorkspaceQuery } from './db';
import { WorkspaceError } from './error';

// A null conversation owner belongs to the primary profile, whose ID stays stable on promotion.
export const profileStudentId = `COALESCE(to_jsonb(p)->>'primary_student_id', '${PRIMARY_STUDENT_ID}')`;
export const conversationStudentId = `COALESCE(to_jsonb(c)->>'student_id',
  (SELECT ${profileStudentId} FROM workspace_profile p WHERE p.owner_id = c.workspace_id))`;

export async function getPrimaryWorkspaceStudentId(workspaceId: string) {
  const { rows: [profile] } = await workspacePool().query<{ id: string }>(
    `SELECT ${profileStudentId} AS id FROM workspace_profile p WHERE p.owner_id = $1`, [workspaceId],
  );
  return profile?.id ?? PRIMARY_STUDENT_ID;
}

export function readWorkspaceStudentId(value: unknown) {
  if (value === undefined || value === PRIMARY_STUDENT_ID) return PRIMARY_STUDENT_ID;
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new WorkspaceError('Student not found.', 404);
  return value.toLowerCase();
}

export function readWorkspaceStudentDetails(nameInput: unknown, programInput: unknown) {
  const name = typeof nameInput === 'string' ? nameInput.trim() : '';
  const program = typeof programInput === 'string' ? programInput.trim() : '';
  if (profileNameError(name) || profileProgramError(program)) {
    throw new WorkspaceError('Enter a name up to 80 characters and a program up to 120 characters.', 400);
  }
  return { name, program };
}

type StudentDetails = Omit<WorkspaceStudent, 'id'>;
type AdditionalStudent = WorkspaceStudent & { slot: number };

function queryAdditionalStudents(client: WorkspaceQuery, workspaceId: string) {
  return client.query<AdditionalStudent>(
    'SELECT id, slot, name, program FROM workspace_additional_student WHERE workspace_id = $1 ORDER BY slot',
    [workspaceId],
  );
}

export async function listAdditionalStudents(workspaceId: string): Promise<WorkspaceStudent[] | null> {
  try {
    const { rows } = await queryAdditionalStudents(workspacePool(), workspaceId);
    return rows.map(({ id, name, program }) => ({ id, name, program }));
  } catch (error) {
    // Existing deployments keep single-student workspaces until migration 005 is applied.
    if ((error as { code?: string }).code === '42P01') return null;
    throw error;
  }
}

export async function lockWorkspaceProfile(client: WorkspaceQuery, workspaceId: string) {
  const { rows: [profile] } = await client.query<{ name: string; studentId: string; additionalEnabled: boolean; primaryRemovalEnabled: boolean }>(
    `SELECT student_name AS name, ${profileStudentId} AS "studentId",
       to_jsonb(p) ? 'primary_student_id' AS "primaryRemovalEnabled",
       to_regclass('workspace_additional_student') IS NOT NULL AS "additionalEnabled"
     FROM workspace_profile p WHERE p.owner_id = $1 FOR UPDATE`,
    [workspaceId],
  );
  if (!profile) throw new WorkspaceError('Complete your profile first.', 409);
  return profile;
}

export async function requireWorkspaceStudent(client: WorkspaceQuery, workspaceId: string, studentId: string, primaryId: string, additionalEnabled: boolean) {
  if (studentId === primaryId) return;
  if (additionalEnabled && studentId !== PRIMARY_STUDENT_ID) {
    const student = await client.query(
      'SELECT 1 FROM workspace_additional_student WHERE workspace_id = $1 AND id = $2',
      [workspaceId, studentId],
    );
    if (student.rowCount) return;
  }
  throw new WorkspaceError('Student not found.', 404);
}

export async function saveWorkspaceStudent(workspaceId: string, details: StudentDetails, studentId?: string | null) {
  return workspaceTransaction(async (client) => {
    const profile = await lockWorkspaceProfile(client, workspaceId);
    const editingId = studentId === null ? profile.studentId : studentId;
    if (!profile.additionalEnabled && editingId !== profile.studentId) {
      throw new WorkspaceError('Additional students are unavailable until the workspace database is updated.', 503);
    }

    const additional = profile.additionalEnabled ? (await queryAdditionalStudents(client, workspaceId)).rows : [];
    const students = [{ id: profile.studentId, name: profile.name }, ...additional];
    if (editingId !== undefined && !students.some(({ id }) => id === editingId)) {
      throw new WorkspaceError('Student not found.', 404);
    }
    if (students.some(({ id, name }) => id !== editingId && name.toLowerCase() === details.name.toLowerCase())) {
      throw new WorkspaceError('Use a different name for this demo student.', 409);
    }

    if (editingId === profile.studentId) {
      await client.query('UPDATE workspace_profile SET student_name = $2, student_program = $3 WHERE owner_id = $1',
        [workspaceId, details.name, details.program]);
      return { id: editingId, ...details };
    }
    if (editingId !== undefined) {
      await client.query('UPDATE workspace_additional_student SET name = $3, program = $4 WHERE workspace_id = $1 AND id = $2',
        [workspaceId, editingId, details.name, details.program]);
      return { id: editingId, ...details };
    }

    const slots = Array.from({ length: WORKSPACE_MAX_STUDENTS - 1 }, (_, i) => i + 2);
    const slot = slots.find(value => !additional.some(student => student.slot === value));
    if (slot === undefined) throw new WorkspaceError(`This workspace can hold up to ${WORKSPACE_MAX_STUDENTS} students.`, 409);
    const { rows: [added] } = await client.query<{ id: string }>(
      'INSERT INTO workspace_additional_student (workspace_id, slot, name, program) VALUES ($1, $2, $3, $4) RETURNING id',
      [workspaceId, slot, details.name, details.program],
    );
    await client.query(
      `INSERT INTO workspace_conversation (id, workspace_id, student_id, title)
       SELECT gen_random_uuid(), $1, $2, $4
       WHERE (SELECT count(*) FROM workspace_conversation WHERE workspace_id = $1) < $3`,
      [workspaceId, added.id, WORKSPACE_MAX_CONVERSATIONS, UNTITLED_CHAT],
    );
    return { id: added.id, ...details };
  });
}

export async function removeWorkspaceStudent(workspaceId: string, studentId: string): Promise<WorkspaceStudent | undefined> {
  return workspaceTransaction(async (client) => {
    const profile = await lockWorkspaceProfile(client, workspaceId);
    if (studentId === profile.studentId) {
      if (!profile.additionalEnabled) throw new WorkspaceError('Keep at least one student in the workspace.', 409);
      const { rows: [next] } = await queryAdditionalStudents(client, workspaceId);
      if (!next) throw new WorkspaceError('Keep at least one student in the workspace.', 409);
      if (!profile.primaryRemovalEnabled) throw new WorkspaceError('Update the workspace database before removing this student.', 409);
      await client.query('DELETE FROM workspace_conversation WHERE workspace_id = $1 AND student_id IS NULL', [workspaceId]);
      await client.query('UPDATE workspace_conversation SET student_id = NULL WHERE workspace_id = $1 AND student_id = $2', [workspaceId, next.id]);
      await client.query(
        'UPDATE workspace_profile SET primary_student_id = $2, student_name = $3, student_program = $4 WHERE owner_id = $1',
        [workspaceId, next.id, next.name, next.program],
      );
      // Their chats now belong to the primary profile and survive removal of the old slot.
      await client.query('DELETE FROM workspace_additional_student WHERE workspace_id = $1 AND id = $2', [workspaceId, next.id]);
      return { id: next.id, name: next.name, program: next.program };
    }
    if (!profile.additionalEnabled || studentId === PRIMARY_STUDENT_ID) throw new WorkspaceError('Student not found.', 404);
    // The student foreign key cascades to their conversations and messages.
    const removed = await client.query(
      'DELETE FROM workspace_additional_student WHERE workspace_id = $1 AND id = $2',
      [workspaceId, studentId],
    );
    if (!removed.rowCount) throw new WorkspaceError('Student not found.', 404);
  }, { retryRollback: true });
}
