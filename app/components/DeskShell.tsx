import type { ReactNode } from 'react';

export function DeskShell({ staff = false, sidebar, navigation, menu, children }: {
  staff?: boolean;
  sidebar?: ReactNode;
  navigation?: ReactNode;
  menu?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`app-shell desk-theme${staff ? ' staff-workspace' : ''}`}>
      {navigation}
      <div className="desk-shell-body">
        {menu}
        {sidebar}
        <div className="app-shell-content">
          {staff ? <div className="staff-workspace-content">{children}</div> : children}
        </div>
      </div>
    </div>
  );
}
