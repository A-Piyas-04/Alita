import { spawnSync } from "node:child_process";

/** The people these tests made up would otherwise get briefs and reminders forever. */
export default function clean() {
  const sql = `delete from auth.users
    where email ~ '^e2e-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}@example\\.com$'`;
  spawnSync("docker", ["exec", "-i", "supabase_db_alita", "psql", "-U", "postgres", "-q"], {
    input: sql,
  });
}
