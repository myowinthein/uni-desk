'use client';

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

const TABS = ['Data', 'Prompts'] as const;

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
    <div style={{ flex: 1, padding: '24px 28px', overflowY: 'auto' }}>
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>Settings</div>
        <div style={{ fontSize: 13, color: 'var(--text-4)', marginTop: 2 }}>Manage data and system configuration</div>
      </div>

      <div style={{ marginBottom: 20 }}>
        <TabList id={tabId} label="Settings sections" labels={TABS} selected={tab} onSelect={setTab} />
      </div>

      <TabPanel id={tabId} index={0} selected={tab}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 21rem), 1fr))', gap: 20, maxWidth: 900 }}>
          {/* Sessions */}
          <SettingCard
            title="Chat Sessions"
            description="All chat sessions and message history stored in Redis"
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
                      iconColor="#6b7280" bg="var(--bg-surface)" />
                    <StatCard label="AI handled" value={sessionStats.data?.ai ?? 0}
                      icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.22 4.22l2.12 2.12M17.66 17.66l2.12 2.12M2 12h3M19 12h3M4.22 19.78l2.12-2.12M17.66 6.34l2.12-2.12"/></svg>}
                      iconColor="#6366f1" bg="var(--bg)" />
                    <StatCard label="Human involved" value={sessionStats.data?.human ?? 0}
                      icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>}
                      iconColor="#10b981" bg="var(--bg-surface)" />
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
            title="Data Sources"
            description="Uploaded CSV / Excel files and their vector embeddings in Upstash"
          >
            {sourceStats.loadError ? (
              <CountLoadError label="sources" onRetry={sourceStats.load} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 1, background: 'var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
                {sourceStats.loading ? <SkeletonCard /> : (
                  <StatCard label="Total sources" value={sourceStats.data?.total ?? 0}
                    icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>}
                    iconColor="#6b7280" bg="var(--bg-surface)" />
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
            description="Student lead submissions captured from the chat entry form"
          >
            {leadStats.loadError ? (
              <CountLoadError label="leads" onRetry={leadStats.load} />
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 1, background: 'var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
                {leadStats.loading ? <SkeletonCard /> : (
                  <StatCard label="Total leads" value={leadStats.data?.total ?? 0}
                    icon={<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
                    iconColor="#f59e0b" bg="var(--bg-surface)" />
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 900 }}>
          <SettingCard title="Local data (no web search)" description="Used when vector search returns results. Chunks are appended at runtime.">
            <PromptBlock value={PROMPT_LOCAL_DATA + PROMPT_LOCAL_DATA_SUFFIX_FOUND} />
          </SettingCard>
          <SettingCard title="Local data (no results)" description="Used when vector search returns nothing and grounding is not triggered.">
            <PromptBlock value={PROMPT_LOCAL_DATA + PROMPT_LOCAL_DATA_SUFFIX_EMPTY} />
          </SettingCard>
          <SettingCard title="Web search (grounding only)" description="Used when no local chunks exist but the question is education-related.">
            <PromptBlock value={PROMPT_GROUNDING_ONLY} />
          </SettingCard>
          <SettingCard title="Web search + local context" description="Used for contact-info queries when local chunks exist. Chunks are appended at runtime.">
            <PromptBlock value={PROMPT_GROUNDING_WITH_CONTEXT} />
          </SettingCard>
        </div>
      </TabPanel>
    </div>
  );
}

function SettingCard({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{title}</div>
        <div style={{ fontSize: 12, color: 'var(--text-4)', marginTop: 2 }}>{description}</div>
      </div>
      <div style={{ padding: '16px 20px', flex: 1 }}>{children}</div>
    </div>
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
        <div style={{ marginBottom: 12, padding: '8px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 7, fontSize: 12, color: '#166534' }}>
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
          style={{
            padding: '7px 14px', fontSize: 13, fontWeight: 500,
            background: canClear ? 'var(--danger-bg)' : 'var(--bg-surface)',
            color: canClear ? 'var(--danger)' : 'var(--text-4)',
            border: `1px solid ${canClear ? 'var(--danger-br)' : 'var(--border)'}`,
            borderRadius: 7, cursor: !canClear ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
          }}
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
            style={{ padding: '7px 14px', fontSize: 13, background: 'transparent', border: '1px solid #d1d5db', borderRadius: 7, color: 'var(--text-3)', fontFamily: 'inherit' }}>
            Cancel
          </button>
          <button onClick={onClear} disabled={!canClear}
            style={{ padding: '7px 14px', fontSize: 13, fontWeight: 500, background: '#dc2626', color: '#ffffff', border: 'none', borderRadius: 7, opacity: canClear ? 1 : 0.7, fontFamily: 'inherit' }}>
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

function PromptBlock({ value }: { value: string }) {
  return (
    <div
      style={{
        width: '100%', boxSizing: 'border-box',
        padding: '10px 12px', fontSize: 12, fontFamily: 'ui-monospace, monospace',
        lineHeight: 1.6, color: 'var(--text-2)', background: 'var(--bg-surface)',
        border: '1px solid var(--border)', borderRadius: 7,
        whiteSpace: 'pre-wrap', wordBreak: 'break-word', userSelect: 'text',
      }}
    >
      {value}
    </div>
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
