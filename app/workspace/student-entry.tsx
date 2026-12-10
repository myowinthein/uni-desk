'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { StudentWorkspaceSeed, WorkspaceLifetimeData } from '@/lib/workspace/contracts';
import { workspaceApi, WorkspaceRequestError } from './client-api';
import { studentRosterFreshMs, studentThreadFreshMs } from './student-read-cache';
import { clearStudentSnapshot, restoreStudentSnapshot, snapshotFromSeed, type StudentWorkspaceSnapshot } from './student-snapshot';
import { StudentEntryShell } from './student-entry-shell';
import { WorkspacePortal } from './workspace-portal';
import { StudentSectionLoading } from './workspace-view-loading';
import { WorkspaceFeedback } from './workspace-feedback';
import { clearStaffSnapshot } from './staff/staff-snapshot';

export function StudentWorkspaceEntry({ workspaceKey, lifetime }: { workspaceKey: string; lifetime: WorkspaceLifetimeData }) {
  const params = useSearchParams();
  const query = params.toString();
  const profile = params.get('view') === 'profile';
  const [snapshot, setSnapshot] = useState<StudentWorkspaceSnapshot>();
  const [checkOnConnect, setCheckOnConnect] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const verifiedAt = lifetime.serverNow ?? lifetime.expiresAt;

  useEffect(() => {
    if (snapshot) return;
    const controller = new AbortController();
    const search = new URLSearchParams(query);
    const cached = restoreStudentSnapshot(workspaceKey, verifiedAt);
    const student = search.get('student');
    const chat = search.get('chat')?.toLowerCase();
    const knownChat = cached?.seed.chat?.conversations.find(item => item.id === chat);
    if (cached && (!student || cached.seed.roster.students.some(item => item.id === student)) && (!chat || knownChat)) {
      setSnapshot({ ...cached, seed: { ...cached.seed, lifetime } });
      const now = Date.now();
      const fresh = (key: string, limit: number) => {
        const age = now - (cached.readAt[key] ?? 0);
        return age >= 0 && age < limit;
      };
      const visibleStudent = student ?? knownChat?.studentId ?? cached.seed.roster.student.id;
      const visibleChat = chat ?? cached.selectedChats[visibleStudent]
        ?? (cached.seed.studentId === visibleStudent ? cached.seed.chat?.conversations[0]?.id : undefined);
      const visibleDataFresh = fresh('roster', studentRosterFreshMs) && (search.get('view') === 'profile' || (
        fresh(`list:${visibleStudent}`, studentThreadFreshMs) && fresh('prompts', studentRosterFreshMs)
        && (!visibleChat || fresh(`thread:${visibleChat}`, studentThreadFreshMs))
      ));
      setCheckOnConnect(!cached.justCreated && visibleDataFresh);
      return;
    }

    search.set('resource', 'initial');
    search.set('workspaceKey', workspaceKey);
    workspaceApi<StudentWorkspaceSeed>(`/student-view?${search}`, { signal: controller.signal, studentWorkspaceKey: workspaceKey })
      .then(seed => { if (!controller.signal.aborted) setSnapshot(snapshotFromSeed(seed)); })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure instanceof WorkspaceRequestError && failure.status === 401) {
          clearStudentSnapshot(workspaceKey);
          clearStaffSnapshot(workspaceKey);
          window.location.replace('/workspace/start?expired=1');
        } else setError('Could not load your workspace.');
      });
    return () => controller.abort();
  }, [attempt, lifetime, query, snapshot, verifiedAt, workspaceKey]);

  if (snapshot) return <WorkspacePortal studentSeed={snapshot.seed} studentSnapshot={snapshot} checkOnConnect={checkOnConnect} />;
  return <StudentEntryShell profile={profile} student={params.get('student') ?? undefined} chat={params.get('chat')}>
    <StudentSectionLoading profile={profile} error={error ? <WorkspaceFeedback message={error}>
      <button type="button" className="workspace-button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Try again</button>
    </WorkspaceFeedback> : undefined} />
  </StudentEntryShell>;
}
