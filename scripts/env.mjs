// Reads .env without ever printing a value. Shared by the other scripts.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const envPath = fileURLToPath(new URL("../.env", import.meta.url));

export function readEnv(path = envPath) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}
