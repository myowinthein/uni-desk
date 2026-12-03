import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { useSearchParams } from 'next/navigation';
import AdminChatsPage from '@/app/admin/chats/page';
import { ToastProvider } from '@/app/components/ToastProvider';
import { AdminWorkspaceContext, initialInboxView, repeatedStaffGuestNames } from '@/app/admin/workspace';
import { groupSessionsByGuest, type AdminSession } from '@/lib/group-sessions';

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  useSearchParams: vi.fn(() => new URLSearchParams()),
}));

it('shows references only for duplicate names while still finding a unique guest by reference', () => {
  const guest = {
    name: 'Jamie Chen', email: '', phone: '', country: '', educationLevel: '',
    programOfInterest: '', intendedIntake: '', mode: 'ai',
    createdAt: '2026-12-01T00:00:00Z', lastActiveAt: '2026-12-01T00:00:00Z',
  } as const;
  const uniqueGuestId = 'f98ba4c2-730c-4a69-9e10-43a7580840ef';
  const sessions: AdminSession[] = [
    { ...guest, id: 'admissions', guestId: '8f2c91a4-51a3-4b7d-a4ed-6883036c1489', title: 'Admissions requirements' },
    { ...guest, id: 'tuition', guestId: 'af0ec3e1-bf66-461d-a113-cca41b0e4ec7', name: 'jamie  chen', title: 'Tuition fees' },
    { ...guest, id: 'intakes', guestId: uniqueGuestId, name: 'Maya', title: 'Intake dates' },
    { ...guest, id: 'programs', guestId: uniqueGuestId, name: 'Maya', title: 'Program options' },
  ];
  const repeatedGuestNames = repeatedStaffGuestNames(groupSessionsByGuest(sessions));

  function renderInbox(query: string) {
    return renderToStaticMarkup(
      <AdminWorkspaceContext.Provider value={{
        sessions, repeatedGuestNames, inboxState: 'ready', inboxRefreshing: false, waiting: 1, queueError: false, leadsVersion: 0, threadReset: 0, connection: 'live',
        inboxView: { ...initialInboxView, query }, setInboxView: () => {},
        refreshInbox: () => {}, canEnableNotifications: false,
        enableNotifications: async () => 'denied',
      }}>
        <ToastProvider><AdminChatsPage /></ToastProvider>
      </AdminWorkspaceContext.Provider>,
    );
  }

  const fullInbox = renderInbox('');
  expect(fullInbox).toContain('Jamie Chen · Guest 8F2C91A4');
  expect(fullInbox).toContain('jamie chen · Guest AF0EC3E1');
  expect(fullInbox).not.toContain('Guest F98BA4C2');

  const filtered = renderInbox('f98ba4c2');
  expect(filtered).not.toContain('Admissions requirements');
  expect(filtered).toContain('Intake dates');
  expect(filtered).toContain('Program options');
  expect(filtered).not.toContain('Tuition fees');
  expect(renderInbox('8f2c91a4')).toContain('Jamie Chen · Guest 8F2C91A4');
});

it('opens only waiting conversations from the dashboard queue link, even with a saved inbox search', () => {
  vi.mocked(useSearchParams).mockReturnValueOnce(
    new URLSearchParams('status=requested') as ReturnType<typeof useSearchParams>,
  );
  const guest = {
    name: 'Jamie Chen', email: '', phone: '', country: '', educationLevel: '',
    programOfInterest: '', intendedIntake: '', guestId: 'jamie', createdAt: '', lastActiveAt: '',
  };
  const inbox = renderToStaticMarkup(
    <AdminWorkspaceContext.Provider value={{
      sessions: [
        { ...guest, id: 'waiting', title: 'Application deadline question', mode: 'requested' },
        { ...guest, id: 'staff', title: 'Course comparison', mode: 'human' },
      ],
      repeatedGuestNames: new Set(), inboxState: 'ready', inboxRefreshing: false, waiting: 1, queueError: false, leadsVersion: 0, threadReset: 0, connection: 'live',
      inboxView: { query: 'Course', filter: 'human', page: 2 }, setInboxView: () => {},
      refreshInbox: () => {}, canEnableNotifications: false, enableNotifications: async () => 'denied',
    }}>
      <ToastProvider><AdminChatsPage /></ToastProvider>
    </AdminWorkspaceContext.Provider>,
  );
  expect(inbox).toContain('href="/admin/sessions/waiting"');
  expect(inbox).not.toContain('href="/admin/sessions/staff"');
});
