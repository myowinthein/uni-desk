import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import AdminChatsPage from '@/app/admin/chats/page';
import { AdminWorkspaceContext, initialInboxView } from '@/app/admin/workspace';
import type { AdminSession } from '@/lib/group-sessions';

it('distinguishes guests with the same name and finds their conversations by the guest reference', () => {
  const guest = {
    name: 'Jamie', email: '', phone: '', country: '', educationLevel: '',
    programOfInterest: '', intendedIntake: '', mode: 'ai',
    createdAt: '2026-12-01T00:00:00Z', lastActiveAt: '2026-12-01T00:00:00Z',
  } as const;
  const firstGuestId = '8f2c91a4-51a3-4b7d-a4ed-6883036c1489';
  const sessions: AdminSession[] = [
    { ...guest, id: 'admissions', guestId: firstGuestId, title: 'Admissions requirements' },
    { ...guest, id: 'intakes', guestId: firstGuestId, name: 'Jamie Chen', title: 'Intake dates' },
    { ...guest, id: 'tuition', guestId: 'af0ec3e1-bf66-461d-a113-cca41b0e4ec7', title: 'Tuition fees' },
  ];

  function renderInbox(query: string) {
    return renderToStaticMarkup(
      <AdminWorkspaceContext.Provider value={{
        sessions, inboxState: 'ready', inboxRefreshing: false, connection: 'live',
        inboxView: { ...initialInboxView, query }, setInboxView: () => {},
        refreshInbox: () => {}, canEnableNotifications: false,
        enableNotifications: async () => 'denied',
      }}>
        <AdminChatsPage />
      </AdminWorkspaceContext.Provider>,
    );
  }

  const fullInbox = renderInbox('');
  expect(fullInbox).toContain('Jamie · Guest 8F2C91A4');
  expect(fullInbox).toContain('Jamie · Guest AF0EC3E1');

  const filtered = renderInbox('8f2c91a4');
  expect(filtered).toContain('Admissions requirements');
  expect(filtered).toContain('Intake dates');
  expect(filtered).not.toContain('Tuition fees');
});
