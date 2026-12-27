import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const PREFIX = "alita-";
const known = new Map<string, (raw: string | null) => void>();

/** A small value kept on this phone. Read `hydrate` first: until then every value is its default. */
export function createStored<T>(name: string, empty: T) {
  const key = PREFIX + name;
  const listeners = new Set<() => void>();
  let value = empty;
  const tell = () => {
    for (const l of listeners) l();
  };
  known.set(key, (raw) => {
    try {
      value = raw === null ? empty : (JSON.parse(raw) as T);
    } catch {
      value = empty;
    }
    tell();
  });
  const read = () => value;
  const write = (to: T) => {
    value = to;
    tell();
    // If the phone refuses, the value still lives as long as the app does.
    AsyncStorage.setItem(key, JSON.stringify(to)).catch(() => undefined);
  };
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  return { read, write, useValue: () => useSyncExternalStore(subscribe, read, read) };
}

let loading: Promise<void> | undefined;
async function load() {
  try {
    for (const [key, raw] of await AsyncStorage.multiGet([...known.keys()])) known.get(key)?.(raw);
  } catch {
    // A broken store means starting empty, not refusing to start.
  }
}
/** Loads everything once, before the first screen or background job. */
export const hydrate = () => (loading ??= load());

/** Drafts, unsent messages and cached screens belong to one person. */
export async function forgetStored(keep: readonly string[] = []) {
  for (const [key, load] of known) if (!keep.includes(key.slice(PREFIX.length))) load(null);
  try {
    const all = await AsyncStorage.getAllKeys();
    const gone = all.filter((k) => k.startsWith(PREFIX) && !keep.includes(k.slice(PREFIX.length)));
    await AsyncStorage.multiRemove(gone);
  } catch {
    // Nothing was kept, so there's nothing to forget.
  }
}
