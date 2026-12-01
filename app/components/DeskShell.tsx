import type { ReactNode } from 'react';

export function DeskShell({ staff = false, sidebar, navigation, children }: {
  staff?: boolean;
  sidebar?: ReactNode;
  navigation?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`app-shell desk-theme${staff ? ' staff-workspace' : ''}`}>
      {sidebar}
      <div className="app-shell-content">
        {navigation}
        {staff ? <div className="staff-workspace-content">{children}</div> : children}
      </div>
    </div>
  );
}
