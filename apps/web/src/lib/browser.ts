"use client";

import { useSyncExternalStore } from "react";

const onlineChange = (tell: () => void) => {
  window.addEventListener("online", tell);
  window.addEventListener("offline", tell);
  return () => {
    window.removeEventListener("online", tell);
    window.removeEventListener("offline", tell);
  };
};
export const useOnline = () =>
  useSyncExternalStore(
    onlineChange,
    () => navigator.onLine,
    () => true,
  );

export function useMedia(query: string) {
  return useSyncExternalStore(
    (tell) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", tell);
      return () => list.removeEventListener("change", tell);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
export const useWide = () => useMedia("(min-width: 1024px)");

/** A small value kept in this browser, shared by every component that reads the same key. */
export function createStored<T>(key: string, empty: T) {
  const listeners = new Set<() => void>();
  let raw: string | null | undefined;
  let value = empty;
  const read = () => {
    let now: string | null = null;
    try {
      now = localStorage.getItem(key);
    } catch {
      return value;
    }
    if (now !== raw) {
      raw = now;
      try {
        value = now === null ? empty : (JSON.parse(now) as T);
      } catch {
        value = empty;
      }
    }
    return value;
  };
  const write = (to: T) => {
    value = to;
    raw = JSON.stringify(to);
    try {
      localStorage.setItem(key, raw);
    } catch {
      // Private windows may refuse. The value then lives as long as the page.
    }
    for (const tell of listeners) tell();
  };
  const subscribe = (tell: () => void) => {
    listeners.add(tell);
    window.addEventListener("storage", tell);
    return () => {
      listeners.delete(tell);
      window.removeEventListener("storage", tell);
    };
  };
  // Named like a hook, so React's compiler treats it as one.
  return { read, write, useValue: () => useSyncExternalStore(subscribe, read, () => empty) };
}
