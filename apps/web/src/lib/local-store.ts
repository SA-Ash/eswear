"use client";

import { useSyncExternalStore } from "react";

// Tiny localStorage-backed store. The server (and first client render) sees
// `initial`, then the persisted value takes over after hydration.
// `persist: false` keeps it in memory only (server data cached for this tab).
export function createStore<T>(key: string, initial: T, { persist = true }: { persist?: boolean } = {}) {
  let state = initial;
  let loaded = false;
  const listeners = new Set<() => void>();

  function load() {
    if (loaded || typeof window === "undefined" || !persist) return;
    loaded = true;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) state = JSON.parse(raw) as T;
    } catch {
      // Storage unavailable (private mode etc.) — keep in-memory state.
    }
  }

  function set(update: (prev: T) => T) {
    load();
    state = update(state);
    if (persist) {
      try {
        window.localStorage.setItem(key, JSON.stringify(state));
      } catch {}
    }
    listeners.forEach((l) => l());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function useValue() {
    return useSyncExternalStore(
      subscribe,
      () => {
        load();
        return state;
      },
      () => initial,
    );
  }

  /** Current value outside React (event handlers, async flows). */
  function get(): T {
    load();
    return state;
  }

  return { set, useValue, get };
}

/* ---------- One-off flash message (e.g. "Box updated") ---------- */

const flashStore = createStore<string | null>("eswear.flash", null);

export function useFlash() {
  return flashStore.useValue();
}

export function setFlash(message: string | null) {
  flashStore.set(() => message);
}
