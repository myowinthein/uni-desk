'use client';

import Link from 'next/link';
import { demoAdmissionsPrompt } from '@/lib/demo-admissions';
import { useState, useEffect, useCallback, useId, useRef } from 'react';
import { TabList, TabPanel } from '@/app/components/Tabs';
import {
  PROMPT_LOCAL_DATA,
  PROMPT_LOCAL_DATA_SUFFIX_FOUND,
  PROMPT_LOCAL_DATA_SUFFIX_EMPTY,
  PROMPT_GROUNDING_ONLY,
  PROMPT_GROUNDING_WITH_CONTEXT,
} from '@/lib/prompts';

interface SessionStats { total: number; ai: number; human: number; }
interface SourceStats { total: number; }
interface LeadStats { total: number; }

function useFetchStat<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error('Could not load counts');
      const counts = await res.json();
      if (!controller.signal.aborted) setData(counts);
    } catch {
      if (!controller.signal.aborted) setLoadError(true);
    } finally {
      if (request.current === controller && !controller.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [url]);

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);
  return { data, loading, load, loadError };
}

function useClearResource(url: string, reload: () => Promise<void>) {
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState<number | null>(null);
  const [error, setError] = useState('');

  const onClear = async () => {
    if (clearing) return;
    setClearing(true);
    setCleared(null);
    setError('');
    try {
      const res = await fetch(url, { method: 'POST' });
      if (!res.ok) throw new Error('Could not confirm deletion');
      const data = await res.json();
      if (!Number.isInteger(data.cleared)) throw new Error('Invalid deletion count');
      setCleared(data.cleared);
      setConfirming(false);
    } catch {
      setError('Could not confirm the deletion. Check the count before trying again.');
    } finally {
      await reload();
      setClearing(false);
    }
  };

  return {
    confirming, clearing, cleared, error,
    onConfirm: () => { setConfirming(true); setCleared(null); setError(''); },
    onClear,
    onCancel: () => { setConfirming(false); setError(''); },
  };
}

const TABS = ['Data', 'AI behavior'] as const;

export default function AdminSettingsPage() {
  const [tab, setTab] = useState(0);
  const tabId = useId();

  const sessionStats = useFetchStat<SessionStats>('/api/admin/sessions/clear');
  const sourceStats = useFetchStat<SourceStats>('/api/admin/sources/clear');
  const leadStats = useFetchStat<LeadStats>('/api/admin/leads/clear');

  const sessionClear = useClearResource('/api/admin/sessions/clear', sessionStats.load);
  const sourceClear = useClearResource('/api/admin/sources/clear', sourceStats.load);
  const leadClear = useClearResource('/api/admin/leads/clear', leadStats.load);

  return (
    <main className="staff-page">
      <header className="staff-page-heading">
        <div>
          <h1>Settings</h1>
          <p>Manage stored data and see which instructions guide AI answers.</p>
        </div>
      </header>

      <div style={{ marginBottom: 20 }}>
        <TabList id={tabId} label="Settings sections" labels={TABS} selected={tab} onSelect={setTab} />
      </div>

      <TabPanel id={tabId} index={0} selected={tab}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 21rem), 1fr))', gap: 20, maxWidth: 900 }}>
          {/* Sessions */}
          <SettingCard
            title="Chat sessions"
            description="Conversation history across the admissions desk."
          >
            {sessionStats.loadError ? (
              <CountLoadError label="sessions" onRetry={sessionStats.load} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13ch), 1fr))', gap: 1, background: 'var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
                {sessionStats.loading ? (
                  <><SkeletonCard /><SkeletonCard /><SkeletonCard /></>
                ) : (
                  <>
                    <StatCard label="Total" value={sessionStats.data?.total ?? 0}
                      icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>}
                      iconColor="var(--text-3)" bg="var(--bg-surface)" />
                    <StatCard label="AI handling" value={sessionStats.data?.ai ?? 0}
                      icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M2 12h3M19 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12"/></svg>}
                      iconColor="var(--accent)" bg="var(--bg)" />
                    <StatCard label="Staff or waiting" value={sessionStats.data?.human ?? 0}
                      icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>}
                      iconColor="var(--success-text)" bg="var(--bg-surface)" />
                  </>
                )}
              </div>
            )}
            <ClearRow
              label="Clear all sessions"
              count={sessionStats.data?.total ?? 0}
              available={!sessionStats.loading && !sessionStats.loadError}
              clearedLabel="session"
              {...sessionClear}
            />
          </SettingCard>

          {/* Sources */}
          <SettingCard
            title="Data sources"
            description="Uploaded CSV and Excel files used to answer admissions questions."
          >
            {sourceStats.loadError ? (
              <CountLoadError label="sources" onRetry={sourceStats.load} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 1, background: 'var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
                {sourceStats.loading ? <SkeletonCard /> : (
                  <StatCard label="Total sources" value={sourceStats.data?.total ?? 0}
                    icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>}
                    iconColor="var(--text-3)" bg="var(--bg-surface)" />
                )}
              </div>
            )}
            <ClearRow
              label="Clear all sources"
              count={sourceStats.data?.total ?? 0}
              available={!sourceStats.loading && !sourceStats.loadError}
              clearedLabel="source"
              {...sourceClear}
            />
          </SettingCard>

          {/* Leads */}
          <SettingCard
            title="Leads"
            description="Details visitors choose to save in their demo profile"
          >
            {leadStats.loadError ? (
              <CountLoadError label="leads" onRetry={leadStats.load} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 1, background: 'var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
                {leadStats.loading ? <SkeletonCard /> : (
                  <StatCard label="Total leads" value={leadStats.data?.total ?? 0}
                    icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
                    iconColor="var(--requested-text)" bg="var(--bg-surface)" />
                )}
              </div>
            )}
            <ClearRow
              label="Clear all leads"
              count={leadStats.data?.total ?? 0}
              available={!leadStats.loading && !leadStats.loadError}
              clearedLabel="lead"
              {...leadClear}
            />
          </SettingCard>

        </div>
      </TabPanel>

      <TabPanel id={tabId} index={1} selected={tab}>
        <div className="staff-ai-settings">
          <SettingCard title="Where answers come from" description="Uni Desk uses Gemini to answer admissions questions.">
            <dl className="staff-ai-routes">
              <div>
                <dt>Cedarbridge demo</dt>
                <dd>When a guest asks about Cedarbridge, the AI uses the fictional campus dataset for that conversation.</dd>
              </div>
              <div>
                <dt>Uploaded sources</dt>
                <dd>For other questions, the AI looks for relevant rows in your CSV and Excel files. <Link className="staff-text-link" href="/admin/sources">Manage sources</Link></dd>
              </div>
              <div>
                <dt>Web search</dt>
                <dd>For education questions, the AI can search the web when there are no relevant rows or the guest asks for contact details.</dd>
              </div>
              <div>
                <dt>Staff handoff</dt>
                <dd>AI replies pause when a guest requests staff. Staff can take over and hand the conversation back to AI.</dd>
              </div>
            </dl>
          </SettingCard>

          <SettingCard title="System prompts" description="Review the read-only instructions used for each answer path.">
            <PromptBlock label="Cedarbridge demo" value={demoAdmissionsPrompt()} />
            <PromptBlock label="Uploaded sources with matching rows" value={PROMPT_LOCAL_DATA + PROMPT_LOCAL_DATA_SUFFIX_FOUND} />
            <PromptBlock label="No matching rows or web search" value={PROMPT_LOCAL_DATA + PROMPT_LOCAL_DATA_SUFFIX_EMPTY} />
            <PromptBlock label="Web search only" value={PROMPT_GROUNDING_ONLY} />
            <PromptBlock label="Web search with matching rows" value={PROMPT_GROUNDING_WITH_CONTEXT} />
          </SettingCard>
        </div>
      </TabPanel>
    </main>
  );
}

function SettingCard({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="staff-settings-card">
      <header>
        <h2>{title}</h2>
        <p>{description}</p>
      </header>
      <div className="staff-settings-card-body">{children}</div>
    </section>
  );
}

function CountLoadError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <div role="alert" style={{ color: 'var(--danger)', marginBottom: 12, fontSize: 13 }}>
      Could not load the count for {label}.{' '}
      <button type="button" className="settings-retry" onClick={onRetry} aria-label={`Retry loading the count for ${label}`}>Retry</button>
    </div>
  );
}

function ClearRow({
  label, count, available, confirming, clearing, cleared, clearedLabel, error,
  onConfirm, onClear, onCancel,
}: {
  label: string; count: number; available: boolean; error: string; confirming: boolean;
  clearing: boolean; cleared: number | null; clearedLabel: string;
  onConfirm: () => void; onClear: () => void; onCancel: () => void;
}) {
  const canClear = available && count > 0 && !clearing;
  const focusReplacement = useRef(false);

  const setActionRef = (button: HTMLButtonElement | null) => {
    if (!button || !focusReplacement.current) return;
    focusReplacement.current = false;
    button.focus();
  };

  return (
    <>
      {cleared !== null && (
        <div style={{ marginBottom: 12, padding: '8px 12px', background: 'var(--success-bg)', border: '1px solid var(--success-br)', borderRadius: 7, fontSize: 12, color: 'var(--success-text)' }}>
          Cleared {cleared} {clearedLabel}{cleared !== 1 ? 's' : ''}.
        </div>
      )}
      {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</p>}
      {!confirming ? (
        <button
          ref={setActionRef}
          onClick={() => {
            focusReplacement.current = true;
            onConfirm();
          }}
          disabled={!canClear}
          className="staff-button staff-danger"
        >
          {label}
        </button>
      ) : (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>Delete all {count} {clearedLabel}{count !== 1 ? 's' : ''}?</span>
          <button ref={setActionRef} onClick={() => {
            focusReplacement.current = true;
            onCancel();
          }} disabled={clearing}
            className="staff-button">
            Cancel
          </button>
          <button onClick={onClear} disabled={!canClear}
            className="staff-button staff-danger">
            {clearing ? 'Clearing…' : 'Confirm'}
          </button>
        </div>
      )}
    </>
  );
}

function StatCard({ label, value, icon, iconColor, bg }: { label: string; value: number; icon: React.ReactNode; iconColor: string; bg: string; }) {
  return (
    <div style={{ minWidth: 0, overflowWrap: 'anywhere', background: bg, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ color: iconColor }}>{icon}</div>
      <div>
        <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--text)', lineHeight: 1 }}>{value}</div>
        <div style={{ fontSize: 11, color: 'var(--text-4)', marginTop: 4 }}>{label}</div>
      </div>
    </div>
  );
}

function PromptBlock({ label, value }: { label: string; value: string }) {
  return (
    <details className="staff-prompt">
      <summary>{label}</summary>
      <pre>{value}</pre>
    </details>
  );
}

function SkeletonCard() {
  return (
    <div style={{ background: 'var(--bg-surface)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="animate-pulse" style={{ width: 15, height: 15, borderRadius: 4, background: 'var(--border)' }} />
      <div>
        <div className="animate-pulse" style={{ width: 40, height: 24, borderRadius: 5, background: 'var(--border)' }} />
        <div className="animate-pulse" style={{ width: 64, height: 11, borderRadius: 4, background: 'var(--border)', marginTop: 8 }} />
      </div>
    </div>
  );
}
