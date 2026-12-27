// Without settings the app talks to the local stack, reached with `adb reverse`. app.config.ts refuses
// a release build like that. The key is the fixed public one every local Supabase starts with.
export const env = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321",
  supabaseKey:
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH",
  apiUrl: process.env.EXPO_PUBLIC_API_URL || "http://127.0.0.1:8000",
};
