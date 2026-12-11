import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/workspace/staff-view/route';
import { PUT } from '@/app/api/workspace/students/route';
import { recoverWorkspaceVectorJobs } from '@/lib/workspace/vector-jobs';

const backend = vi.hoisted(() => ({
  session: vi.fn(), support: vi.fn(), query: vi.fn(), roster: vi.fn(), saveStudent: vi.fn(), sources: vi.fn(), all: vi.fn(), list: vi.fn(),
}));
const owner = '550e8400-e29b-41d4-a716-446655440000';
const replaced = '6c498929-a3e3-4a61-850c-50bb31ec6119';
const chat = '62018ee8-0076-4146-ab0b-0c6dc9497ebe';
const expiresAt = new Date('2028-01-01');
const maxExpiresAt = new Date('2028-01-02');

vi.mock('@/lib/workspace/temporary', () => ({ temporarySession: backend.session }));
vi.mock('@/lib/workspace/support', () => ({
  rootWorkspaceId: (request: NextRequest) => request.nextUrl.searchParams.get('workspace'),
  canViewWorkspace: backend.support,
}));
vi.mock('@/lib/workspace/db', () => ({ workspacePool: () => ({ query: backend.query }) }));
vi.mock('@/lib/workspace/vector-jobs', () => ({ recoverWorkspaceVectorJobs: vi.fn() }));
vi.mock('@/lib/workspace/data', () => ({ getWorkspaceData: backend.all, getWorkspaceRoster: backend.roster, listWorkspaceConversations: backend.list }));
vi.mock('@/lib/workspace/sources', () => ({ listWorkspaceSources: backend.sources }));
vi.mock('@/lib/workspace/events', () => ({ publishWorkspace: vi.fn(), workspaceEventOrigin: vi.fn() }));
vi.mock('@/lib/workspace/students', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/workspace/students')>(), saveWorkspaceStudent: backend.saveStudent,
}));

function read(params: string, workspaceKey?: string) {
  return new NextRequest(`http://localhost/api/workspace/staff-view?${params}`, {
    headers: workspaceKey ? { 'x-uni-desk-workspace': workspaceKey } : {},
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  backend.session.mockResolvedValue({ id: owner, email: '', expiresAt, maxExpiresAt });
  backend.query.mockResolvedValue({ rows: [{ displayName: 'Demo advising', expiresAt, maxExpiresAt, waiting: 2 }] });
  backend.sources.mockResolvedValue([]);
  vi.mocked(recoverWorkspaceVectorJobs).mockResolvedValue(undefined);
});

it('opens Sources with the waiting badge and keeps inbox and student data off the initial request', async () => {
  const response = await GET(read('resource=initial&view=sources', owner));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ header: { workspaceKey: owner, waiting: 2 }, panel: { sources: [] } });
  expect(backend.sources).toHaveBeenCalledWith(owner);
  expect(backend.roster).not.toHaveBeenCalled();
  expect(backend.list).not.toHaveBeenCalled();
  expect(backend.query).toHaveBeenCalledTimes(1);
  expect(recoverWorkspaceVectorJobs).toHaveBeenCalledWith(owner);
});

it('does not read or write replacement workspace data for a stale staff tab', async () => {
  const response = await GET(read('resource=initial&view=students', replaced));
  const write = await PUT(new NextRequest('http://localhost/api/workspace/students', {
    method: 'PUT', headers: { 'x-uni-desk-workspace': replaced },
    body: JSON.stringify({ studentId: 'primary', studentName: 'Other student', response: 'staff' }),
  }));
  expect(response.status).toBe(401);
  expect(write.status).toBe(401);
  expect(backend.roster).not.toHaveBeenCalled();
  expect(recoverWorkspaceVectorJobs).not.toHaveBeenCalled();
  expect(backend.saveStudent).not.toHaveBeenCalled();
});

it('scopes an inbox-row refresh to the authorized support workspace and a staff-visible conversation', async () => {
  backend.support.mockResolvedValueOnce(null).mockResolvedValueOnce({ expiresAt });
  backend.list.mockResolvedValue([{ id: chat, title: 'Admissions', mode: 'requested' }]);
  const url = `resource=row&workspace=${replaced}&chat=${chat}`;
  expect((await GET(read(url))).status).toBe(404);
  expect(backend.list).not.toHaveBeenCalled();
  const response = await GET(read(url));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: chat, mode: 'requested' });
  expect(backend.list).toHaveBeenCalledWith(replaced, undefined, { staffOnly: true, id: chat });
});

it('allows message search in a support workspace only after verifying admin access', async () => {
  backend.support.mockResolvedValueOnce(null).mockResolvedValueOnce({ expiresAt });
  const match = { chatId: chat, messageId: '233714ec-fdea-4c2e-83a1-a3a748417875', excerpt: 'The placement year is optional.' };
  backend.query.mockResolvedValueOnce({ rows: [match] });
  const url = `resource=search&workspace=${replaced}&q=placement`;
  expect((await GET(read(url))).status).toBe(404);
  expect(backend.query).not.toHaveBeenCalled();

  const response = await GET(read(url));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([match]);
  expect(backend.query).toHaveBeenCalledWith(expect.any(String), [replaced, null, 'placement']);
});

it('shows the latest conversation per student while counting all conversations with student messages', async () => {
  const students = [
    { id: 'primary', name: 'Alex Tan', program: '' },
    { id: replaced, name: 'Alex Tan', program: '' },
    { id: chat, name: 'Casey Lee', program: '' },
  ];
  const latest = new Date('2026-12-04T05:00:00Z');
  const otherStudent = new Date('2026-12-04T04:55:00Z');
  backend.roster.mockResolvedValue({ students });
  backend.query.mockImplementation(async (sql: string) => {
    if (sql.includes('LEFT JOIN LATERAL')) return { rows: [
      { id: 'latest', studentId: 'primary', mode: 'ended', title: 'Campus tours', lastActiveAt: latest, preview: 'Can I visit?' },
      { id: 'other', studentId: replaced, mode: 'ai', title: 'Scholarships', lastActiveAt: otherStudent, preview: 'How do I apply?' },
      { id: 'older', studentId: 'primary', mode: 'ai', title: 'Fees', lastActiveAt: new Date('2026-12-04T04:45:00Z'), preview: 'How much?' },
      { id: 'empty', studentId: chat, mode: 'ai', title: 'New conversation', lastActiveAt: null, preview: null },
    ] };
    if (sql.includes('WITH activity_bounds')) return { rows: [{ observedAt: latest, messages: { student: 5 } }] };
    if (sql.includes('WITH sources')) return { rows: [{ csvRows: 0, excelRows: 0 }] };
    if (sql.includes('has_table_privilege')) return { rows: [{ available: false, gemini: false }] };
    throw new Error('Unexpected staff dashboard query');
  });

  const response = await GET(read('resource=panel&view=dashboard', owner));
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data.students).toEqual({ total: 3, participating: 2, conversationsPerStudent: 1.5, messagesPerStudent: 2.5 });
  expect(data.recent).toEqual([
    { id: 'latest', studentId: 'primary', studentName: 'Alex Tan', title: 'Campus tours', preview: 'Can I visit?', lastActiveAt: latest.toISOString() },
    { id: 'other', studentId: replaced, studentName: 'Alex Tan', title: 'Scholarships', preview: 'How do I apply?', lastActiveAt: otherStudent.toISOString() },
  ]);
});
