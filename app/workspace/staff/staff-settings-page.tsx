import type { ReactNode } from 'react';
import { RouteLoading } from '@/app/components/RouteLoading';
import { WorkspacePage } from '../workspace-page';
import { WorkspaceProfileCard } from '../workspace-profile';
import { WorkspaceSettingsCard } from '../workspace-settings';

export function StaffSettingsPage({ gemini, organization, geminiError, organizationError }: {
  gemini?: ReactNode; organization?: ReactNode; geminiError?: ReactNode; organizationError?: ReactNode;
}) {
  return <WorkspacePage title="Settings">
    <div className="desk-settings-grid">
      {gemini ?? <WorkspaceSettingsCard>
        {geminiError ? <div className="workspace-load-feedback">{geminiError}</div> : <RouteLoading>Loading Gemini settings…</RouteLoading>}
      </WorkspaceSettingsCard>}
      {organization ?? <WorkspaceProfileCard>
        {organizationError ? <div className="workspace-load-feedback">{organizationError}</div> : <RouteLoading>Loading organization profile…</RouteLoading>}
      </WorkspaceProfileCard>}
    </div>
  </WorkspacePage>;
}
