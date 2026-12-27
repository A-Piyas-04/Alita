// Runs uv inside services/api on any OS, whether uv is on PATH or only installed as a Python module.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../services/api", import.meta.url));
const has = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore" }).status === 0;
const candidates = [
  ["uv", []],
  ["python", ["-m", "uv"]],
  ["python3", ["-m", "uv"]],
  ["py", ["-m", "uv"]],
];
const found = candidates.find(([cmd, pre]) => has(cmd, [...pre, "--version"]));
if (!found) {
  console.error("uv is missing. Install it from https://docs.astral.sh/uv/ and run this again.");
  process.exit(1);
}
const [cmd, pre] = found;
const run = spawnSync(cmd, [...pre, ...process.argv.slice(2)], { stdio: "inherit", cwd });
process.exit(run.status ?? 1);
