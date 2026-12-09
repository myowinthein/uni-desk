import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ToastProvider } from '@/app/components/ToastProvider';
import { WorkspaceProfile } from '@/app/workspace/workspace-profile';
import { WorkspaceStudentForm } from '@/app/workspace/workspace-student-profile';
const noop = () => {};

it('disables Save for existing organization and student profiles while allowing student creation', () => {
  const html = renderToStaticMarkup(<ToastProvider>
    <WorkspaceProfile displayName="Sample Advising" scope={{ workspaceKey: 'workspace' }} readOnly={false} onSave={noop} />
    <WorkspaceStudentForm student={{ id: 'student', name: 'Jamie Chen', program: '' }}
      onSave={async () => {}} />
    <WorkspaceStudentForm onSave={async () => {}} />
  </ToastProvider>);

  expect(html.match(/<button[^>]*disabled=""[^>]*>Save changes<\/button>/g)).toHaveLength(2);
  expect(html).toMatch(/<button(?![^>]*disabled=)[^>]*>Create student<\/button>/);
});
