// Generates WORKER_SECRET and CREDENTIALS_KEY once and appends them to .env. Values are never printed.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { envPath, readEnv } from "./env.mjs";

if (!existsSync(envPath)) writeFileSync(envPath, "");
const env = readEnv();
const wanted = {
  WORKER_SECRET: () => randomBytes(36).toString("base64url"),
  // Fernet wants 32 bytes, url-safe base64 with padding.
  CREDENTIALS_KEY: () => randomBytes(32).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"),
};
const lines = Object.entries(wanted)
  .filter(([key]) => !env[key])
  .map(([key, make]) => `${key}=${make()}`);
if (lines.length) {
  // An empty "KEY=" line from the template would win over nothing, so later lines take precedence.
  const current = readFileSync(envPath, "utf8");
  appendFileSync(envPath, `${current && !current.endsWith("\n") ? "\n" : ""}${lines.join("\n")}\n`);
}
console.log(lines.length ? `Added ${lines.length} generated secret(s) to .env.` : "Secrets exist.");
