import type { PoolClient } from 'pg';
import { UNTITLED_CHAT } from '@/lib/chat-title';
import { profileNameError, profileProgramError } from '@/lib/profile-fields';
import { UUID_RE } from '@/lib/uuid';
import { PRIMARY_STUDENT_ID, WORKSPACE_MAX_CONVERSATIONS, WORKSPACE_MAX_STUDENTS, type WorkspaceStudent } from './contracts';
import { workspacePool, workspaceTransaction } from './db';
import { WorkspaceError } from './http';

// A primary student uses the existing profile and null conversation owner FK.
export const conversationStudentId = `COALESCE(to_jsonb(c)->>'student_id', '${PRIMARY_STUDENT_ID}')`;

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

function queryAdditionalStudents(client: Pick<PoolClient, 'query'>, workspaceId: string) {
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

export async function lockWorkspaceProfile(client: PoolClient, workspaceId: string) {
  const { rows: [profile] } = await client.query<{ name: string; additionalEnabled: boolean }>(
    `SELECT student_name AS name,
       to_regclass('workspace_additional_student') IS NOT NULL AS "additionalEnabled"
     FROM workspace_profile WHERE owner_id = $1 FOR UPDATE`,
    [workspaceId],
  );
  if (!profile) throw new WorkspaceError('Complete your profile first.', 409);
  return profile;
}

export async function requireWorkspaceStudent(client: PoolClient, workspaceId: string, studentId: string, additionalEnabled: boolean) {
  if (studentId === PRIMARY_STUDENT_ID) return;
  if (additionalEnabled) {
    const student = await client.query(
      'SELECT 1 FROM workspace_additional_student WHERE workspace_id = $1 AND id = $2',
      [workspaceId, studentId],
    );
    if (student.rowCount) return;
  }
  throw new WorkspaceError('Student not found.', 404);
}

export async function saveWorkspaceStudent(workspaceId: string, details: StudentDetails, studentId?: string) {
  return workspaceTransaction(async (client) => {
    const profile = await lockWorkspaceProfile(client, workspaceId);
    if (!profile.additionalEnabled && studentId !== PRIMARY_STUDENT_ID) {
      throw new WorkspaceError('Additional students are unavailable until the workspace database is updated.', 503);
    }

    const additional = profile.additionalEnabled ? (await queryAdditionalStudents(client, workspaceId)).rows : [];
    const students = [{ id: PRIMARY_STUDENT_ID, name: profile.name }, ...additional];
    if (studentId !== undefined && !students.some(({ id }) => id === studentId)) {
      throw new WorkspaceError('Student not found.', 404);
    }
    if (students.some(({ id, name }) => id !== studentId && name.toLowerCase() === details.name.toLowerCase())) {
      throw new WorkspaceError('Use a different name for this demo student.', 409);
    }

    if (studentId === PRIMARY_STUDENT_ID) {
      await client.query('UPDATE workspace_profile SET student_name = $2, student_program = $3 WHERE owner_id = $1',
        [workspaceId, details.name, details.program]);
      return { id: studentId, ...details };
    }
    if (studentId !== undefined) {
      await client.query('UPDATE workspace_additional_student SET name = $3, program = $4 WHERE workspace_id = $1 AND id = $2',
        [workspaceId, studentId, details.name, details.program]);
      return { id: studentId, ...details };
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

export async function removeWorkspaceStudent(workspaceId: string, studentId: string) {
  if (studentId === PRIMARY_STUDENT_ID) throw new WorkspaceError('The starting student is required for this workspace.', 409);
  await workspaceTransaction(async (client) => {
    const profile = await lockWorkspaceProfile(client, workspaceId);
    if (!profile.additionalEnabled) throw new WorkspaceError('Student not found.', 404);
    // The student foreign key cascades to their conversations and messages.
    const removed = await client.query(
      'DELETE FROM workspace_additional_student WHERE workspace_id = $1 AND id = $2',
      [workspaceId, studentId],
    );
    if (!removed.rowCount) throw new WorkspaceError('Student not found.', 404);
  });
}
