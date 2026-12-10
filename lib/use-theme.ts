'use client';
import { useSyncExternalStore } from 'react';
import { DARK_SCHEME_QUERY, THEME_KEY, type ThemePreference } from './theme-preference';

const listeners = new Set<() => void>();
let preference: ThemePreference;
let stopListening: (() => void) | undefined;

function readPreference(): ThemePreference | undefined {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return undefined;
  }
}

function applyPreference(next: ThemePreference) {
  preference = next;
  const dark = next === 'dark' || (next === null && window.matchMedia?.(DARK_SCHEME_QUERY).matches);
  document.documentElement.classList.toggle('dark', Boolean(dark));
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    const system = window.matchMedia?.(DARK_SCHEME_QUERY);
    const handleSystem = () => {
      if (preference === null) applyPreference(null);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_KEY && event.key !== null) return;
      try {
        if (event.storageArea !== window.localStorage) return;
        const saved = readPreference();
        if (saved !== undefined) applyPreference(saved);
      } catch {
        // Keep the current appearance if storage becomes unavailable.
      }
    };
    system?.addEventListener?.('change', handleSystem);
    window.addEventListener('storage', handleStorage);
    stopListening = () => {
      system?.removeEventListener?.('change', handleSystem);
      window.removeEventListener('storage', handleStorage);
    };
    applyPreference(readPreference() ?? null);
  }

  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      stopListening?.();
      stopListening = undefined;
    }
  };
}

const isDark = () => document.documentElement.classList.contains('dark');
const serverSnapshot = () => null;

function toggle() {
  const next = isDark() ? 'light' : 'dark';
  applyPreference(next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // The choice still applies in this view.
  }
}

export function useTheme() {
  const dark = useSyncExternalStore<boolean | null>(subscribe, isDark, serverSnapshot);
  return { dark, toggle };
}

export function ThemeSync() {
  useTheme();
  return null;
}
