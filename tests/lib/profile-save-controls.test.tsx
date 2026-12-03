import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import ProfilePage from '@/app/(user-area)/profile/page';
import { ToastProvider } from '@/app/components/ToastProvider';
import { WorkspaceProfile } from '@/app/workspace/workspace-profile';
import { WorkspaceStudentForm } from '@/app/workspace/workspace-student-profile';
import type { LeadData } from '@/lib/types';

const guest = vi.hoisted(() => ({ profile: null as LeadData | null }));

vi.mock('@/app/(user-area)/UserAreaContext', () => ({
  useUserArea: () => ({ guestId: 'guest', lead: guest.profile, setLead: vi.fn() }),
}));

const noop = () => {};

it('disables Save for a saved guest profile and permits the first save when the profile is missing', () => {
  guest.profile = {
    guestId: 'guest', name: 'Jamie Chen', programOfInterest: 'Computer Science', email: '', phone: '',
    country: '', educationLevel: '', intendedIntake: '', submittedAt: '2026-12-04',
  };
  const saved = renderToStaticMarkup(<ToastProvider><ProfilePage /></ToastProvider>);
  guest.profile = null;
  const firstSave = renderToStaticMarkup(<ToastProvider><ProfilePage /></ToastProvider>);

  expect(saved).toContain('value="Jamie Chen"');
  expect(saved).toMatch(/<button[^>]*disabled=""[^>]*>Save profile<\/button>/);
  expect(firstSave).toMatch(/<button(?![^>]*disabled=)[^>]*>Save profile<\/button>/);
});

it('disables Save for existing organization and student profiles while allowing student creation', () => {
  const html = renderToStaticMarkup(<ToastProvider>
    <WorkspaceProfile displayName="Sample Advising" workspaceKey="workspace" onSave={noop} />
    <WorkspaceStudentForm student={{ id: 'student', name: 'Jamie Chen', program: '' }}
      submitLabel="Save changes" onSave={async () => {}} />
    <WorkspaceStudentForm submitLabel="Create student" onSave={async () => {}} />
  </ToastProvider>);

  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save profile<\/button>/);
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save changes<\/button>/);
  expect(html).toMatch(/<button(?![^>]*disabled=)[^>]*>Create student<\/button>/);
});
