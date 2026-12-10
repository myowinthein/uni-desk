'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { canRetryDatabaseResponse } from '@/app/workspace/client-api';
import { retryWorkspaceRead } from '@/lib/workspace/database-error.mjs';

type Entry = {
  value?: unknown;
  time: number;
  request?: Promise<unknown>;
  controller?: AbortController;
};

export function createAdminDataCache() {
  const entries = new Map<string, Entry>();
  const watchers = new Map<string, Set<() => void>>();

  function set(key: string, value: unknown) {
    entries.get(key)?.controller?.abort();
    entries.delete(key);
    entries.set(key, { value, time: Date.now() });
    watchers.get(key)?.forEach(listener => listener());
    const prefix = 'sources-preview:';
    if (key.startsWith(prefix)) {
      const completed = [...entries].filter(([name, entry]) => name.startsWith(prefix) && !entry.request);
      if (completed.length > 2) entries.delete(completed[0][0]);
    }
    if (entries.size > 32) {
      for (const [oldest, entry] of entries) {
        if (entry.request) continue;
        entries.delete(oldest);
        break;
      }
    }
  }

  function invalidate(prefix: string, discard = false) {
    for (const [key, entry] of entries) {
      if (!key.startsWith(prefix)) continue;
      entry.controller?.abort();
      if (discard) entries.delete(key);
      else entries.set(key, { value: entry.value, time: 0 });
    }
  }

  async function read<T>(key: string, freshMs: number, load: (signal: AbortSignal) => Promise<T>,
    { refresh = false }: { refresh?: boolean } = {}): Promise<T> {
    const known = entries.get(key);
    if (!refresh && known) {
      if (known.request) return known.request as Promise<T>;
      const age = Date.now() - known.time;
      if (known.value !== undefined && age >= 0 && age < freshMs) return known.value as T;
    }
    const controller = new AbortController();
    const entry: Entry = { value: known?.value, time: known?.time ?? 0, controller };
    entries.set(key, entry);
    known?.controller?.abort();
    const request = load(controller.signal).then(value => {
      if (entries.get(key) !== entry) throw new DOMException('A newer read replaced this request.', 'AbortError');
      entry.controller = undefined;
      set(key, value);
      return value;
    }).finally(() => {
      if (entries.get(key) === entry) {
        entry.request = undefined;
        entry.controller = undefined;
        if (entry.value === undefined) entries.delete(key);
      }
    });
    entry.request = request;
    return request;
  }

  function watch(key: string, listener: () => void) {
    const listeners = watchers.get(key) ?? new Set<() => void>();
    listeners.add(listener);
    watchers.set(key, listeners);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) watchers.delete(key);
    };
  }

  return {
    watch,
    get: <T,>(key: string) => entries.get(key)?.value as T | undefined,
    set, read, invalidate, clear: () => invalidate('', true),
  };
}

const AuthenticatedAdminData = createContext<ReturnType<typeof createAdminDataCache> & {
  request: (input: string, init?: RequestInit) => Promise<Response>;
  leave: (broadcast?: boolean) => void;
} | null>(null);

export function AdminDataProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [cache] = useState(createAdminDataCache);
  const leave = useCallback((broadcast = true) => {
    cache.clear();
    if (broadcast && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('uni-desk:admin-auth');
      channel.postMessage('signed-out');
      channel.close();
    }
    router.replace('/admin/login');
  }, [cache, router]);
  useEffect(() => {
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('uni-desk:admin-auth') : undefined;
    if (channel) channel.onmessage = event => { if (event.data === 'signed-out') leave(false); };
    return () => { channel?.close(); cache.clear(); };
  }, [cache, leave]);

  const request = useCallback(async (input: string, init?: RequestInit) => {
    const fetchData = () => fetch(input, { cache: 'no-store', ...init });
    const response = await (!init?.method || init.method === 'GET'
      ? retryWorkspaceRead(fetchData, canRetryDatabaseResponse, init?.signal ?? undefined) : fetchData());
    if (response.status === 401) leave();
    return response;
  }, [leave]);
  const value = useMemo(() => ({ ...cache, request, leave }), [cache, request, leave]);
  return <AuthenticatedAdminData.Provider value={value}>{children}</AuthenticatedAdminData.Provider>;
}

export function useAdminData() {
  const data = useContext(AuthenticatedAdminData);
  if (!data) throw new Error('Admin data requires a verified layout.');
  return data;
}

export function adminReadAborted(error: unknown) {
  return error instanceof Error && error.name === 'AbortError';
}
