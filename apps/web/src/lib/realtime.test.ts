import { TABLE_TOPICS } from "@alita/api-client";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("only listens to tables the database publishes: one stranger silences them all", () => {
  const folder = join(__dirname, "../../../../supabase/migrations");
  const sql = readdirSync(folder)
    .map((file) => readFileSync(join(folder, file), "utf8"))
    .join("\n");
  const published = [...sql.matchAll(/alter publication supabase_realtime add table([^;]+);/g)]
    .flatMap((m) => m[1]!.split(","))
    .map((name) => name.trim().replace("public.", ""))
    .sort();
  expect(Object.keys(TABLE_TOPICS).sort()).toEqual(published);
});
