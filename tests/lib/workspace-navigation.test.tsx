import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/app/components/ToastProvider';
import WorkspaceLoading from '@/app/workspace/loading';
import { staffWorkspaceHref, staffWorkspaceLocation, studentWorkspaceHref } from '@/app/workspace/workspace-navigation';
import { WorkspacePortal } from '@/app/workspace/workspace-portal';
import type { StudentWorkspaceSeed, WorkspaceConversation } from '@/lib/workspace/contracts';

const useSearchParams = vi.hoisted(() => vi.fn());
const usePathname = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ usePathname, useSearchParams, useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

const primary = { id: 'primary', name: 'Primary student', program: '' };
const other = { id: '550e8400-e29b-41d4-a716-446655440000', name: 'Other student', program: '' };
const primaryChat = '2876020e-eaaf-42dd-bf6e-3eebcba5da3b';
const otherChat = '62018ee8-0076-4146-ab0b-0c6dc9497ebe';

function renderStudent(query: string, hasStudentMessage = true) {
  useSearchParams.mockReturnValue(new URLSearchParams(query));
  const conversation: WorkspaceConversation = { id: otherChat, studentId: other.id, title: 'Program options', mode: 'ai',
    updatedAt: '2026-12-04T00:00:00.000Z', revision: 1, messageCount: Number(hasStudentMessage), hasStudentMessage };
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

it('returns to the selected student and empty chat even when Staff opens a different chat', () => {
  const html = renderStudent(`view=chats&student=${other.id}&chat=${otherChat}`, false);
  const staffLink = `/workspace/staff?view=chats&returnStudent=${other.id}&returnChat=${otherChat}`;
  expect(html).toContain(`href="${staffLink.replaceAll('&', '&amp;')}"`);

  const { studentReturn } = staffWorkspaceLocation(new URL(staffLink, 'http://localhost').searchParams);
  const staffChatLink = staffWorkspaceHref('chats', { chat: primaryChat, studentReturn });
  const next = staffWorkspaceLocation(new URL(staffChatLink, 'http://localhost').searchParams);
  expect(next.chat).toBe(primaryChat);
  expect(studentWorkspaceHref('chats', next.studentReturn)).toBe(`/workspace?view=chats&student=${other.id}&chat=${otherChat}`);
});

it('shows the requested staff menu while the workspace loads', () => {
  usePathname.mockReturnValue('/workspace/staff');
  useSearchParams.mockReturnValue(new URLSearchParams(`view=chats&chat=${otherChat}`));

  const html = renderToStaticMarkup(<WorkspaceLoading />);

  expect(html).toContain('aria-label="Staff workspace navigation"');
  expect(html).toContain(`href="/workspace/staff?view=chats&amp;chat=${otherChat}"`);
  expect(html).toContain('aria-current="page"');
  expect(html).toContain('Chat inbox');
  expect(html.match(/Loading chats…/g)).toHaveLength(1);
  expect(html).not.toContain('aria-label="Student navigation"');
  expect(html).not.toContain('aria-label="Switch to student view"');
});

it('keeps the student profile selected while the workspace loads', () => {
  usePathname.mockReturnValue('/workspace');
  useSearchParams.mockReturnValue(new URLSearchParams(`view=profile&student=${other.id}`));

  const html = renderToStaticMarkup(<WorkspaceLoading />);

  expect(html).toContain('aria-label="Student navigation"');
  expect(html).toContain('<h1>Student profile</h1>');
  expect(html).toContain('Profile details');
  expect(html).toContain('Loading profile…');
  expect(html).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="/workspace\\?view=profile&amp;student=${other.id}"[^>]*>Profile</a>`));
  expect(html).not.toContain('aria-label="Staff workspace navigation"');
});

it('keeps a staff section title visible while loading its data', () => {
  usePathname.mockReturnValue('/workspace/staff');
  useSearchParams.mockReturnValue(new URLSearchParams('view=sources'));
  const html = renderToStaticMarkup(<WorkspaceLoading />);
  expect(html).toContain('<h1>Sources</h1>');
  expect(html).toContain('Loading sources…');
  expect(html).not.toContain('route-loading-full-page');
});

it('renders both staff settings cards with their own loading states', () => {
  usePathname.mockReturnValue('/workspace/staff');
  useSearchParams.mockReturnValue(new URLSearchParams('view=settings'));
  const html = renderToStaticMarkup(<WorkspaceLoading />);
  expect(html).toContain('<h1>Settings</h1>');
  expect(html).toMatch(/<h2>Gemini<\/h2>.*Loading Gemini settings…<\/div><\/section>/);
  expect(html).toMatch(/<h2>Organization profile<\/h2>.*Loading organization profile…<\/div><\/section>/);
  expect(html).not.toContain('Loading settings…');
});
