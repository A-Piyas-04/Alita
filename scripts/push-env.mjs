// Sends the settings in .env to your two Vercel projects. Values travel over stdin, so they never
// show up in a command line, a process list or this output.
//
//   node scripts/push-env.mjs api alita-api
//   node scripts/push-env.mjs web alita-web
//   node scripts/push-env.mjs api alita-api --dry-run     names only, sends nothing
import { spawnSync } from "node:child_process";
import { readEnv } from "./env.mjs";

const env = readEnv();
/** Setting on Vercel -> where its value comes from. */
const same = (...names) => Object.fromEntries(names.map((name) => [name, env[name]]));
const targets = {
  api: {
    needed: {
      ...same(
        "GEMINI_API_KEY",
        "SUPABASE_URL",
        "SUPABASE_PUBLISHABLE_KEY",
        "DATABASE_URL",
        "ALLOWED_EMAILS",
        "WORKER_SECRET",
        "CREDENTIALS_KEY",
        "WEB_ORIGIN",
        "API_URL",
      ),
      CRON_SECRET: env.WORKER_SECRET,
    },
    optional: same(
      "GEMINI_MODEL_MAIN",
      "GEMINI_MODEL_BACKUP",
      "GEMINI_MODEL_SMART",
      "GEMINI_MODEL_TEAM",
      "GEMINI_MODEL_TRANSCRIBE",
      "GEMINI_MODEL_EMBED",
      "GOOGLE_OAUTH_CLIENT_ID",
      "GOOGLE_OAUTH_CLIENT_SECRET",
      "TAVILY_API_KEY",
      "WIKIPEDIA_CONTACT",
      "EMAIL_SENDING",
    ),
  },
  web: {
    needed: {
      NEXT_PUBLIC_SUPABASE_URL: env.SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLISHABLE_KEY,
      NEXT_PUBLIC_API_URL: env.API_URL,
      NEXT_PUBLIC_SITE_URL: env.WEB_ORIGIN,
    },
    optional: {},
  },
};

const [which, project, ...flags] = process.argv.slice(2);
const target = targets[which];
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!target || !/^[a-z0-9._-]+$/.test(project ?? ""))
  stop("Use: node scripts/push-env.mjs <api|web> <vercel-project-name> [--dry-run]");

/** The names people fill in, which the web app has under its own names. */
const inEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "SUPABASE_URL",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "SUPABASE_PUBLISHABLE_KEY",
  NEXT_PUBLIC_API_URL: "API_URL",
  NEXT_PUBLIC_SITE_URL: "WEB_ORIGIN",
  CRON_SECRET: "WORKER_SECRET",
};
const say = (names) => [...new Set(names.map((name) => inEnv[name] ?? name))].join(", ");
const missing = Object.keys(target.needed).filter((name) => !target.needed[name]);
if (missing.length) stop(`Fill these in .env first: ${say(missing)}`);
const local = Object.keys(target.needed).filter((name) =>
  /localhost|127\.0\.0\.1/.test(target.needed[name]),
);
if (local.length) stop(`These still point at this computer: ${say(local)}`);

const all = Object.entries({ ...target.needed, ...target.optional }).filter(([, value]) => value);
console.log(`${all.length} settings for ${project}: ${all.map(([name]) => name).join(", ")}`);
if (flags.includes("--dry-run")) process.exit(0);

const { status } = spawnSync(
  `pnpm dlx vercel@latest env set --file - --environment production --force --project ${project}`,
  {
    shell: true,
    input: all.map(([name, value]) => `${name}=${value}`).join("\n") + "\n",
    stdio: ["pipe", "inherit", "inherit"],
    env: { ...process.env, ...(env.VERCEL_TOKEN ? { VERCEL_TOKEN: env.VERCEL_TOKEN } : {}) },
  },
);
if (status) stop("Vercel didn't take them. Read its message above, then run this again.");
console.log("Saved. They apply from the next deployment on.");
