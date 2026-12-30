// Shows which settings are present. Never prints a value.
import { readEnv } from "./env.mjs";

const env = readEnv();
const groups = {
  "AI (without it ALITA runs on the demo brain)": ["GEMINI_API_KEY"],
  "Needed to deploy": [
    "SUPABASE_PROJECT_REF",
    "SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY",
    "DATABASE_URL",
    "ALLOWED_EMAILS",
    "WORKER_SECRET",
    "CREDENTIALS_KEY",
    "WEB_ORIGIN",
    "API_URL",
  ],
  "Optional tokens for the command-line tools": [
    "SUPABASE_ACCESS_TOKEN",
    "VERCEL_TOKEN",
    "EXPO_TOKEN",
  ],
  "Optional features": [
    "GOOGLE_SERVICES_JSON",
    "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET",
    "TAVILY_API_KEY",
    "WIKIPEDIA_CONTACT",
    "EMAIL_SENDING",
  ],
};
let missing = 0;
for (const [title, keys] of Object.entries(groups)) {
  console.log(`\n${title}`);
  for (const key of keys) {
    const ok = Boolean(env[key]);
    if (!ok && title === "Needed to deploy") missing += 1;
    console.log(`  ${ok ? "present" : "missing"}  ${key}`);
  }
}
if (process.argv.includes("--deploy") && missing) {
  console.error(`\n${missing} setting(s) still needed before deploying. See DEPLOY.md.`);
  process.exit(1);
}
