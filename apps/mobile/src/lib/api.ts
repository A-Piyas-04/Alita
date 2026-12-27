import { createApi } from "@alita/api-client";
import { env } from "./env";
import { supabase } from "./supabase";

export const api = createApi({
  baseUrl: env.apiUrl,
  getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  onSignedOut: () => void supabase.auth.signOut({ scope: "local" }),
});
