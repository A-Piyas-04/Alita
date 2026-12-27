// FastAPI's OpenAPI output -> packages/api-client/src/schema.d.ts. `--check` fails if it is out of date.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const contract = fileURLToPath(new URL("../packages/api-client/openapi.json", import.meta.url));
const exported = spawnSync(
  "node",
  ["scripts/uv.mjs", "run", "python", "-m", "app.export_openapi"],
  {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ALITA_IGNORE_ENV_FILE: "1" },
  },
);
if (exported.status !== 0) {
  console.error(exported.stderr);
  process.exit(1);
}
const text = `${JSON.stringify(JSON.parse(exported.stdout), null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(contract, "utf8").replaceAll("\r\n", "\n") === text) process.exit(0);
  console.error("The API changed. Run `pnpm gen:api` and commit the result.");
  process.exit(1);
}
writeFileSync(contract, text);
const generated = spawnSync("pnpm --filter @alita/api-client generate", {
  cwd: root,
  stdio: "inherit",
  shell: true,
});
process.exit(generated.status ?? 1);
