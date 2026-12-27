import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";
import { env } from "./env";
import { secureStorage } from "./secure";

/** For signing in and for "something changed" signals. Data goes through the API. */
export const supabase = createClient(env.supabaseUrl, env.supabaseKey, {
  auth: {
    storage: secureStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

/** Tokens are only renewed while someone is looking. A paused app would keep failing at it. */
export function watchAuth() {
  const follow = (state?: string | null) =>
    void (state === "active" ? supabase.auth.startAutoRefresh() : supabase.auth.stopAutoRefresh());
  follow(AppState.currentState);
  const sub = AppState.addEventListener("change", follow);
  return () => sub.remove();
}
