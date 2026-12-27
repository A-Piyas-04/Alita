// A small throwaway Postgres with pgvector for the API tests, kept apart from the dev database.
// Set TEST_DATABASE_URL to use your own local server instead.
import { spawnSync } from "node:child_process";

const name = "alita-test-db";
const docker = (...args) => spawnSync("docker", args, { encoding: "utf8" });

if (process.env.TEST_DATABASE_URL) process.exit(0);
if (process.argv[2] === "down") {
  docker("rm", "-f", name);
  process.exit(0);
}
if (docker("info").status !== 0) {
  console.error(
    "Start Docker Desktop, or set TEST_DATABASE_URL to a local Postgres with pgvector.",
  );
  process.exit(1);
}
if (!docker("ps", "-q", "-f", `name=^${name}$`).stdout.trim()) {
  docker("rm", "-f", name);
  const started = docker(
    ...["run", "-d", "--name", name, "-p", "127.0.0.1:54329:5432"],
    ...["-e", "POSTGRES_PASSWORD=postgres", "--tmpfs", "/var/lib/postgresql/data"],
    ...["pgvector/pgvector:pg17", "-c", "fsync=off", "-c", "full_page_writes=off"],
  );
  if (started.status !== 0) {
    console.error(started.stderr);
    process.exit(1);
  }
}
for (let i = 0; i < 60; i += 1) {
  const ready = docker("exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "postgres");
  if (ready.status === 0) process.exit(0);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
}
console.error("The test database did not start.");
process.exit(1);
