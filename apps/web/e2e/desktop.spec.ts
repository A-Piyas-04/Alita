import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { computer, database, expect, hear, talks, test } from "./fixtures";

/** What the page asked the computer for. */
const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { asked: [string, ...unknown[]][] }).asked);

test("she learns the names of what she may open, and opens it once", async ({ page, user }) => {
  await computer(page);
  await page.goto("/settings?tab=connections");
  await page.getByRole("button", { name: "Add a folder" }).click();
  await expect(page.getByRole("button", { name: "Remove Thesis" })).toBeVisible();
  const mine = async () => (await user.calls.devices()).find((d) => d.platform === "desktop");
  await expect.poll(async () => (await mine())?.offers.folders).toEqual(["Thesis"]);
  const { id } = (await mine())!;

  // She wants it opened. This page notices, does it, and says so.
  database(
    `insert into actions (user_id, key, tool, title, args, device_id)
     values ('${user.id}', '${randomUUID()}', 'computer.open', 'Open Thesis',
             '{"path": "Thesis"}', '${id}')`,
  );
  const opened = async () => (await asked(page)).filter(([what]) => what === "perform");
  await expect
    .poll(opened)
    .toEqual([["perform", { tool: "computer.open", args: { path: "Thesis" } }]]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove Thesis" })).toBeVisible();
  expect(await opened()).toEqual([]);

  await page.getByRole("button", { name: "Remove Thesis" }).click();
  await expect.poll(async () => (await mine())?.offers.folders).toEqual([]);
});

test("a browser shows no list for a computer", async ({ page, user }) => {
  await page.goto("/settings?tab=connections");
  await expect(page.getByText("This one.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a folder" })).toHaveCount(0);
  expect((await user.calls.devices())[0]!.can).toEqual(["device.continue"]);
});

test("the floating Orbit talks, and opens things in the large window", async ({ page, user }) => {
  await talks(page);
  await computer(page);
  await page.goto("/float");
  expect(user.id).toBeTruthy();
  await page.getByRole("button", { name: "Talk to ALITA" }).click();
  const card = page.getByRole("region", { name: "Talking with ALITA" });
  await expect(card.getByText("I'm listening")).toBeVisible();
  await expect
    .poll(async () => (await asked(page)).filter(([what]) => what === "fit").at(-1)?.[1])
    .toBeGreaterThan(300);
  await hear(page, "Open the planner.");
  await expect
    .poll(async () => (await asked(page)).filter(([what]) => what === "front"))
    .toEqual([["front", "/planner"]]);
  await expect(page).toHaveURL(/float/);
  // The keys that started it end it.
  await page.evaluate(() => (window as unknown as { shortcut: () => void }).shortcut());
  await expect(card).toBeHidden();
});
