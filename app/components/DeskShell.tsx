import type { ReactNode } from 'react';

export function DeskShell({ staff = false, sidebar, navigation, children }: {
  staff?: boolean;
  sidebar?: ReactNode;
  navigation?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`app-shell desk-theme${staff ? ' staff-workspace' : ''}`}>
      {navigation}
      <div className="desk-shell-body">
        {sidebar}
        <div className="app-shell-content">
          {staff ? <div className="staff-workspace-content">{children}</div> : children}
        </div>
      </div>
    </div>
  );
}
