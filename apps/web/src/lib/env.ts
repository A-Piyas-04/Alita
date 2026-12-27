// Without settings the app talks to the local stack. next.config.ts refuses a hosted build like that.
// The key is the fixed public one every local Supabase starts with, not a secret.
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321",
  supabaseKey:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH",
  apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
};
