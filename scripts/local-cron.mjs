// Points the local database's scheduler at the local API, so background work runs like it does
// when hosted. Only ever touches the container that `pnpm db:start` made. `pnpm dev` runs it too:
// with --quiet it has nothing to say, and a database that isn't there is for the API to report.
import { spawnSync } from "node:child_process";
import { readEnv } from "./env.mjs";

const quiet = process.argv.includes("--quiet");
const secret = readEnv().WORKER_SECRET;
if (!secret) {
  if (!quiet) console.error("Run `pnpm setup` first.");
  process.exit(quiet ? 0 : 1);
}
const literal = (text) => `'${text.replace(/'/g, "''")}'`;
const put = (name, value) => `
  delete from vault.secrets where name = '${name}';
  select vault.create_secret(${literal(value)}, '${name}');`;
// The SQL goes in through stdin, so the secret never shows up in a process list.
const run = spawnSync(
  "docker",
  ["exec", "-i", "supabase_db_alita", "psql", "-U", "postgres", "-q", "-v", "ON_ERROR_STOP=1"],
  {
    input:
      put("alita_api_url", "http://host.docker.internal:8000") + put("alita_worker_secret", secret),
    encoding: "utf8",
  },
);
if (run.status !== 0) {
  if (!quiet) console.error("Couldn't reach the local database. Is `pnpm db:start` running?");
  process.exit(quiet ? 0 : 1);
}
if (!quiet)
  console.log("The local scheduler now calls http://localhost:8000 when something is due.");
