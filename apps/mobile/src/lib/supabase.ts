import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";
import { env } from "./env";
import { secureStorage } from "./secure";

// The name the library would pick itself, said out loud so the kept session can be looked up.
const KEPT_AS = `sb-${new URL(env.supabaseUrl).hostname.split(".")[0]}-auth-token`;

/** For signing in and for "something changed" signals. Data goes through the API. */
export const supabase = createClient(env.supabaseUrl, env.supabaseKey, {
  auth: {
    storageKey: KEPT_AS,
    storage: secureStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

/** Whether this phone still holds a session, valid or waiting to be renewed. */
export const hasSession = async () => (await secureStorage.getItem(KEPT_AS)) !== null;

/** Tokens are only renewed while someone is looking. A paused app would keep failing at it. */
export function watchAuth() {
  const follow = (state?: string | null) =>
    void (state === "active" ? supabase.auth.startAutoRefresh() : supabase.auth.stopAutoRefresh());
  follow(AppState.currentState);
  const sub = AppState.addEventListener("change", follow);
  return () => sub.remove();
}
