import { type Page, _electron as electron } from "@playwright/test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WEB } from "./env";
import { database, expect, test } from "./fixtures";

/** The finished desktop program with the real web app: `ALITA_EXE=…/ALITA.exe pnpm e2e real-desktop`. */
test("the desktop program and the web app are one", async ({ user }) => {
  const executablePath = process.env.ALITA_EXE;
  test.skip(!executablePath, "Only when asked for");
  const data = mkdtempSync(join(tmpdir(), "alita-electron-"));
  const thesis = join(data, "Thesis");
  mkdirSync(thesis);
  writeFileSync(join(thesis, "Chapter 1.txt"), "x");
  const settings = { server: WEB, folders: [{ name: "Thesis", path: thesis }] };
  writeFileSync(join(data, "settings.json"), JSON.stringify(settings));

  const app = await electron.launch({ executablePath, args: [`--user-data-dir=${data}`] });
  try {
    const main = await app.firstWindow();
    await main.waitForURL(`${WEB}/**`);
    await main.evaluate(
      (value) => localStorage.setItem("sb-127-auth-token", value),
      JSON.stringify(user.session),
    );
    await main.goto(`${WEB}/settings?tab=connections`);
    await expect(main.getByRole("heading", { name: "This computer" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Remove Thesis" })).toBeVisible();
    const mine = async () => (await user.calls.devices()).find((d) => d.platform === "desktop");
    await expect.poll(async () => (await mine())?.offers.folders).toEqual(["Thesis"]);

    // She looks for a file: written down on the server, done by the program, told by the server.
    const key = crypto.randomUUID();
    database(
      `insert into actions (user_id, key, tool, title, args, device_id)
       values ('${user.id}', '${key}', 'computer.find', 'Look for a file',
               '{"words": "chapter"}', '${(await mine())!.id}')`,
    );
    const how = () =>
      database(`select status || ' ' || coalesce(result, '') from actions where key = '${key}'`);
    await expect.poll(how, { timeout: 15_000 }).toContain("done Thesis/Chapter 1.txt");

    const small = app.waitForEvent("window") as Promise<Page>;
    await main.evaluate("window.alitaDesktop.floating(true)");
    await expect((await small).getByRole("button", { name: "Talk to ALITA" })).toBeVisible();
  } finally {
    await app.evaluate(({ app: it }) => it.quit()).catch(() => undefined);
  }
});
