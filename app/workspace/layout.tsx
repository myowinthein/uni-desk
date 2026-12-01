import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Education Workspace | Uni Desk',
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <div className="desk-theme workspace-shell">{children}</div>;
}
