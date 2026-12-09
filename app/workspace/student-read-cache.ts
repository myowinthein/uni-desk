type Entry = { version: number; readAt?: number; pending?: Promise<void>; controller?: AbortController };

export const studentRosterFreshMs = 60_000;
export const studentThreadFreshMs = 20_000;

export function createStudentReadCache(initial: readonly string[] = [], now = Date.now, savedTimes?: Record<string, number>) {
  const entries = new Map<string, Entry>(initial.map(key => [key, { version: 0, readAt: savedTimes ? savedTimes[key] : now() }]));
  let closed = false;

  function entryFor(key: string) {
    let entry = entries.get(key);
    if (!entry) { entry = { version: 0 }; entries.set(key, entry); }
    return entry;
  }

  function remember(key: string) {
    if (closed) return;
    const entry = entryFor(key);
    entry.version++;
    entry.readAt = now();
  }

  function invalidate(key: string) {
    const entry = entries.get(key);
    if (!entry) return;
    entry.version++;
    entry.readAt = undefined;
  }

  function invalidatePrefix(prefix: string) {
    for (const key of entries.keys()) if (key.startsWith(prefix)) invalidate(key);
  }

  function invalidatePending(key: string) {
    if (entries.get(key)?.pending) invalidate(key);
  }

  function fence(key: string) {
    const entry = entries.get(key);
    if (entry) entry.version++;
  }

  function isFresh(key: string, freshMs: number) {
    const readAt = entries.get(key)?.readAt;
    return readAt !== undefined && now() - readAt < freshMs;
  }

  function read<T>(key: string, freshMs: number, load: (signal: AbortSignal) => Promise<T>, apply: (value: T) => void) {
    if (closed) return Promise.resolve();
    const entry = entryFor(key);
    if (isFresh(key, freshMs)) return Promise.resolve();
    if (entry.pending) return entry.pending;

    const controller = new AbortController();
    entry.controller = controller;
    const pending = (async () => {
      while (!controller.signal.aborted && !closed) {
        const version = entry.version;
        try {
          const result = await load(controller.signal);
          if (controller.signal.aborted || closed) return;
          if (entry.version === version) {
            entry.readAt = now();
            apply(result);
            return;
          }
        } catch (error) {
          if (controller.signal.aborted || closed) return;
          if (entry.version === version) throw error;
        }
        if (entry.readAt !== undefined) return;
        // Live updates during a read coalesce into one fresh read after it completes.
      }
    })().finally(() => {
      if (entry.controller === controller) {
        entry.pending = undefined;
        entry.controller = undefined;
      }
    });
    entry.pending = pending;
    return pending;
  }

  function abortReads() {
    for (const entry of entries.values()) {
      entry.controller?.abort();
      entry.pending = undefined;
      entry.controller = undefined;
    }
  }

  function close() {
    closed = true;
    abortReads();
    entries.clear();
  }

  function timestamps() {
    return Object.fromEntries([...entries].flatMap(([key, entry]) => entry.readAt === undefined ? [] : [[key, entry.readAt]]));
  }

  function restoreTimestamps(savedTimes: Record<string, number>) {
    if (closed) return;
    for (const [key, time] of Object.entries(savedTimes)) {
      if (Number.isFinite(time) && time <= now()) entryFor(key).readAt = time;
    }
  }

  return { read, remember, isFresh, invalidate, invalidatePrefix, invalidatePending, fence, abortReads, close, timestamps,
    restoreTimestamps, active: () => !closed };
}
