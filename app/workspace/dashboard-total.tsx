import type { ReactNode } from 'react';

export function DashboardTotal({ label, value, children }: { label: ReactNode; value: number; children?: ReactNode }) {
  return <div className="workspace-dashboard-total">
    <dt>{label}</dt>
    <dd className="workspace-dashboard-number">{value.toLocaleString()}</dd>
    {children && <dd>{children}</dd>}
  </div>;
}
