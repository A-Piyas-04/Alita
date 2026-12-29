export const WEB = "http://localhost:3100";
export const API = "http://localhost:8100";
export const SUPABASE = "http://127.0.0.1:54321";
/** Every local Supabase starts with this public key. */
export const KEY = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
/** Only for the throwaway API these tests start. */
export const SECRET = "only-for-local-browser-tests-0123456789";

/** Where the tests' people live. Some tests need it to be day there: after midnight here, run them
 *  with `E2E_TZ=America/New_York`. */
export const TZ = process.env.E2E_TZ || "Asia/Dhaka";
