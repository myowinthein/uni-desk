import { RouteLoading } from '@/app/components/RouteLoading';
import { StudentEntryShell } from './student-entry-shell';

export default function Loading() {
  return <StudentEntryShell><RouteLoading>Loading workspace…</RouteLoading></StudentEntryShell>;
}
