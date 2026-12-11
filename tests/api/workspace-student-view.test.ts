import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { PUT } from '@/app/api/workspace/profile/route';
import { GET } from '@/app/api/workspace/student-view/route';
import { getStudentWorkspaceSeed } from '@/lib/workspace/student-view';
import { studentResourceVersion } from '@/lib/workspace/student-sync';

const reads = vi.hoisted(() => ({
  session: vi.fn(), roster: vi.fn(), list: vi.fn(), query: vi.fn(), thread: vi.fn(), save: vi.fn(), full: vi.fn(),
}));
const student = { id: 'primary', name: 'Sample Student', program: 'Computing' };
const alternate = { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Another Student', program: '' };
const session = { id: 'workspace-a', email: '', expiresAt: new Date('2028-01-01'), maxExpiresAt: new Date('2028-01-02') };
const conversation = { id: '62018ee8-0076-4146-ab0b-0c6dc9497ebe', studentId: alternate.id, title: 'Program options', mode: 'ai',
  updatedAt: '2026-12-04T00:00:00.000Z', revision: 1, messageCount: 0, hasStudentMessage: false };

vi.mock('@/lib/workspace/temporary', () => ({ temporarySession: reads.session }));
vi.mock('@/lib/workspace/data', () => ({ getWorkspaceRoster: reads.roster, listWorkspaceConversations: reads.list,
  getWorkspaceData: reads.full, saveWorkspaceProfile: vi.fn() }));
vi.mock('@/lib/workspace/conversations', () => ({ getWorkspaceThread: reads.thread }));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: reads.query }) }));
vi.mock('@/lib/workspace/students', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/students')>(), saveWorkspaceStudent: reads.save,
}));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: vi.fn(), workspaceEventOrigin: () => undefined }));

beforeEach(() => {
  vi.resetAllMocks();
  reads.session.mockResolvedValue(session);
  reads.roster.mockResolvedValue({ student, students: [student, alternate], studentLimit: 3, profile: { email: '', displayName: 'Demo' } });
  reads.list.mockResolvedValue([conversation]);
  reads.thread.mockResolvedValue({ conversation, messages: [] });
  reads.query.mockResolvedValue({ rows: [] });
  reads.save.mockResolvedValue({ ...alternate, name: 'Updated Student' });
});

it('opens Profile without loading a conversation list, messages, or source metadata', async () => {
  const seed = await getStudentWorkspaceSeed(session, { view: 'profile', student: alternate.id, chat: conversation.id });

  expect(seed.studentId).toBe(alternate.id);
  expect(seed.chat).toBeUndefined();
  expect(reads.list).not.toHaveBeenCalled();
  expect(reads.thread).not.toHaveBeenCalled();
  expect(reads.query).not.toHaveBeenCalled();
});

it('loads the linked student’s chat list and reuses the selected thread on the first Chat render', async () => {
  const seed = await getStudentWorkspaceSeed(session, { view: 'chats', chat: conversation.id });

  expect(seed.studentId).toBe(alternate.id);
  expect(seed.chat?.thread?.conversation.id).toBe(conversation.id);
  expect(reads.list).toHaveBeenCalledWith(session.id, alternate.id);
  expect(reads.thread).toHaveBeenCalledTimes(1);
});

it('uses the current workspace sources for prompts, including older sources without stored suggestions', async () => {
  const url = `http://localhost/api/workspace/student-view?resource=prompts&workspaceKey=${session.id}`;
  reads.query.mockResolvedValueOnce({ rows: [
    { filename: 'Discover Uni sample.csv', questions: null, sheets: [
      { name: '', headers: ['Institution', 'Program', 'Length'], rows: [['Harbour College', 'BSc Design', '3 years']] },
    ] },
    { filename: 'admissions.pdf', questions: ['What does Admissions say about scholarships?'], sheets: null },
  ] }).mockResolvedValueOnce({ rows: [
    { filename: 'admissions.pdf', questions: ['What does Admissions say about application deadlines?'], sheets: null },
  ] });

  expect(await (await GET(new NextRequest(url))).json()).toEqual([
    'How long is BSc Design at Harbour College?',
    'What does Admissions say about scholarships?',
  ]);
  expect(await (await GET(new NextRequest(url))).json()).toEqual(['What does Admissions say about application deadlines?']);
});

it('returns the saved student without re-reading the whole workspace', async () => {
  const response = await PUT(new NextRequest('http://localhost/api/workspace/profile', {
    method: 'PUT', headers: { 'x-uni-desk-workspace': session.id },
    body: JSON.stringify({ studentId: alternate.id, studentName: 'Updated Student', response: 'student' }),
  }));

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ student: { ...alternate, name: 'Updated Student' } });
  expect(reads.full).not.toHaveBeenCalled();
});

it('rejects reads and writes from a tab whose workspace changed', async () => {
  const read = await GET(new NextRequest('http://localhost/api/workspace/student-view?resource=roster&workspaceKey=old-workspace'));
  const write = await PUT(new NextRequest('http://localhost/api/workspace/profile', {
    method: 'PUT', headers: { 'x-uni-desk-workspace': 'old-workspace' },
    body: JSON.stringify({ studentName: 'Name from an old tab' }),
  }));

  expect(read.status).toBe(401);
  expect(write.status).toBe(401);
  expect(reads.roster).not.toHaveBeenCalled();
  expect(reads.save).not.toHaveBeenCalled();
});

it('searches messages for the selected student only after verifying the workspace', async () => {
  const match = { chatId: conversation.id, messageId: '233714ec-fdea-4c2e-83a1-a3a748417875', excerpt: 'The placement year is optional.' };
  reads.query.mockResolvedValue({ rows: [match] });
  const url = 'http://localhost/api/workspace/student-view?resource=search';
  const params = new URLSearchParams({ student: alternate.id, q: 'placement' });
  params.set('workspaceKey', 'stale-workspace');
  expect((await GET(new NextRequest(`${url}&${params}`))).status).toBe(401);
  expect(reads.query).not.toHaveBeenCalled();

  params.set('workspaceKey', session.id);
  const response = await GET(new NextRequest(`${url}&${params}`));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([match]);
  expect(reads.query).toHaveBeenCalledWith(expect.any(String), [session.id, alternate.id, 'placement']);
});

it('reconnects with only session and selected chat metadata when visible resources are unchanged', async () => {
  const roster = await reads.roster();
  const params = new URLSearchParams({ resource: 'sync', workspaceKey: session.id, student: alternate.id, chat: conversation.id });
  params.set('rosterVersion', await studentResourceVersion('roster', roster));
  params.set('conversationVersion', await studentResourceVersion('conversations', [{ ...conversation, mode: 'ai' }]));
  params.set('promptVersion', await studentResourceVersion('prompts', []));

  const response = await GET(new NextRequest(`http://localhost/api/workspace/student-view?${params}`));
  const payload = await response.json();

  expect(response.status).toBe(200);
  expect(Object.keys(payload).sort()).toEqual(['lifetime', 'selected']);
  expect(payload.selected.id).toBe(conversation.id);
  expect(reads.thread).not.toHaveBeenCalled();
});
