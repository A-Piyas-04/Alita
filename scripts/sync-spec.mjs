// The prompts and the model's schema live in the API. This copies them back to spec/, and
// `--check` (run by the tests) fails when the two drift apart.
import { cpSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const pairs = [["services/api/app/ai/schemas.py", "spec/schemas/turn_result.py"]];
for (const file of readdirSync(at("services/api/app/ai/prompts"), { recursive: true })) {
  if (file.endsWith(".md")) {
    pairs.push([`services/api/app/ai/prompts/${file}`, `spec/prompts/${file}`]);
  }
}
if (process.argv.includes("--check")) {
  const text = (path) => readFileSync(at(path), "utf8").replace(/\r\n/g, "\n");
  const stale = pairs.filter(([from, to]) => text(from) !== text(to)).map(([, to]) => to);
  if (stale.length) {
    console.error(`Out of date: ${stale.join(", ")}. Run \`node scripts/sync-spec.mjs\`.`);
    process.exit(1);
  }
} else {
  for (const [from, to] of pairs) cpSync(at(from), at(to));
  const run = spawnSync(
    process.execPath,
    [at("scripts/uv.mjs"), "run", "python", at("spec/schemas/turn_result.py")],
    { stdio: "inherit" },
  );
  process.exit(run.status ?? 1);
}
