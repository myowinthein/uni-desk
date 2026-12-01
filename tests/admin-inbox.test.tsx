import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import AdminChatsPage from '@/app/admin/chats/page';
import { ToastProvider } from '@/app/components/ToastProvider';
import { AdminWorkspaceContext, initialInboxView, repeatedStaffGuestNames } from '@/app/admin/workspace';
import { groupSessionsByGuest, type AdminSession } from '@/lib/group-sessions';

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
        sessions, repeatedGuestNames, inboxState: 'ready', inboxRefreshing: false, connection: 'live',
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
