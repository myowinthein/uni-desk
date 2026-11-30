import type { Metadata } from 'next';
import './workspace.css';

export const metadata: Metadata = {
  title: 'Demo Workspace | Uni Desk',
  robots: { index: false, follow: false },
};

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <div className="desk-theme workspace-shell">{children}</div>;
}
