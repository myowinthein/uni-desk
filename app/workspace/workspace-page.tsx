import type { ReactNode } from 'react';

export function WorkspacePage({ title, description, action, narrow = false, children }: {
  title: string;
  description?: string;
  action?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <main className={narrow ? 'workspace-page workspace-page-narrow' : 'workspace-page'}>
      <header className="workspace-page-header">
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </main>
  );
}
