import { createApi, createStream } from "@alita/api-client";
import { env } from "./env";
import { supabase } from "./supabase";

const server = {
  baseUrl: env.apiUrl,
  getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  onSignedOut: () => void supabase.auth.signOut({ scope: "local" }),
};
export const api = createApi(server);
export const stream = createStream(server);
