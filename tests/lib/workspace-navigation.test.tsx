import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/app/components/ToastProvider';
import { staffWorkspaceHref } from '@/app/workspace/workspace-navigation';
import { WorkspacePortal } from '@/app/workspace/workspace-portal';
import type { StudentWorkspaceSeed, WorkspaceConversation } from '@/lib/workspace/contracts';

const useSearchParams = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useSearchParams, useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

const primary = { id: 'primary', name: 'Primary student', program: '' };
const other = { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Other student', program: '' };
const primaryChat = '2876020e-eaaf-42dd-bf6e-3eebcba5da3b';
const otherChat = '62018ee8-0076-4146-ab0b-0c6dc9497ebe';

function renderStudent(query: string) {
  useSearchParams.mockReturnValue(new URLSearchParams(query));
  const conversation: WorkspaceConversation = { id: otherChat, studentId: other.id, title: 'Program options', mode: 'ai',
    updatedAt: '2026-12-04T00:00:00.000Z', revision: 1, messageCount: 1, hasStudentMessage: true };
  const seed: StudentWorkspaceSeed = {
    workspaceKey: 'workspace-a', studentId: other.id,
    roster: { student: primary, students: [primary, other], studentLimit: 3, profile: { email: '', displayName: null } },
    lifetime: { expiresAt: '2028-01-01T00:00:00Z', maxExpiresAt: '2028-01-01T03:00:00Z' },
    chat: { conversations: [conversation], prompts: [] },
  };
  return renderToStaticMarkup(<ToastProvider><WorkspacePortal studentSeed={seed} studentSnapshot={{
    seed, threads: {}, readAt: {}, selectedChats: { [primary.id]: primaryChat, [other.id]: otherChat },
  }} /></ToastProvider>);
}

it('opens the primary profile from a bare URL and links back to its remembered chat after another student was loaded', () => {
  const html = renderStudent('view=profile');

  expect(html).toContain('value="Primary student"');
  expect(html).toContain('href="/workspace?view=profile"');
  expect(html).toContain(`href="/workspace?view=chats&amp;chat=${primaryChat}"`);
});

it('links from an additional student’s chat to that student’s profile without the chat ID', () => {
  const html = renderStudent(`view=chats&chat=${otherChat}`);

  expect(html).toContain(`href="/workspace?view=profile&amp;student=${other.id}"`);
  expect(html).toContain(`href="/workspace?view=chats&amp;student=${other.id}&amp;chat=${otherChat}"`);
});

it('keeps staff chat IDs on chat links and retains the workspace ID in the super-admin view', () => {
  expect(staffWorkspaceHref('dashboard', { chat: primaryChat })).toBe('/workspace/staff?view=dashboard');
  expect(staffWorkspaceHref('chats', { chat: primaryChat })).toBe(`/workspace/staff?view=chats&chat=${primaryChat}`);
  expect(staffWorkspaceHref('sources', { workspace: 'workspace-a', chat: primaryChat })).toBe('/admin/workspaces?view=sources&workspace=workspace-a');
});
