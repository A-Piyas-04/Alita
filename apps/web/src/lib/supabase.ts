import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/** For signing in and for "something changed" signals. Data goes through the API. */
export const supabase = createClient(env.supabaseUrl, env.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
