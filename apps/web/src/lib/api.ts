import { createApi, createStream } from "@alita/api-client";
import { env } from "./env";
import { supabase } from "./supabase";

const how = {
  baseUrl: env.apiUrl,
  getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  onSignedOut: () => void supabase.auth.signOut({ scope: "local" }),
};
export const api = createApi(how);
export const stream = createStream(how);
