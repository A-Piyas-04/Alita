import { expect, runJobs, test } from "./fixtures";

test("handed over, done alone, and the result is there", async ({ page, user }) => {
  await page.goto("/work");
  await page.getByRole("button", { name: "Hand me work" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("What is on my plate");
  await dialog.getByLabel("What should come out?").fill("A short look at everything still open");
  await dialog.getByRole("button", { name: "Start now" }).click();
  await expect(dialog.locator("p[role=status]")).toContainText("Starting in a moment");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  // The rest happens without this page: its worker, a slice at a time.
  await expect(async () => {
    await runJobs(user, "work.%");
    expect((await user.calls.works())[0]!.recent[0]!.finished_at).toBeTruthy();
  }).toPass({ timeout: 40_000 });
  await page.reload();
  await page.getByRole("button", { name: /What is on my plate/ }).click();
  await expect(dialog.getByRole("list", { name: "Steps" })).toContainText(
    "Look at what is on your list",
  );
  await expect(dialog.getByRole("heading", { name: "Only a demo so far" })).toBeVisible();
  await expect(dialog.getByText(/\d+ AI requests?/)).toBeVisible();
  await dialog.getByRole("button", { name: "Do it again" }).click();
  const { id } = (await user.calls.works())[0]!;
  await expect.poll(async () => (await user.calls.work(id)).recent.length).toBe(2);
});

test("on a rhythm: paused, picked up again, stopped for good", async ({ page, user }) => {
  await page.goto("/work");
  await page.getByRole("button", { name: "Hand me work" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Monday news");
  await dialog.getByLabel("What should come out?").fill("What is new about solar cells");
  await dialog.getByLabel("When").selectOption("week");
  await dialog.getByLabel("At", { exact: true }).fill("08:00");
  await dialog.getByRole("button", { name: "Take it on" }).click();
  const state = dialog.locator("p[role=status]");
  await expect(state).toContainText("Next");
  await dialog.getByRole("button", { name: "Pause" }).click();
  await expect(state).toHaveText("Paused");
  expect((await user.calls.works())[0]!.status).toBe("paused");
  await dialog.getByRole("button", { name: "Go on" }).click();
  await expect(state).toContainText("Next");
  await dialog.getByRole("button", { name: "Stop for good" }).click();
  await expect(state).toHaveText("Stopped");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Over" })).toBeVisible();
});

test("another app starts it with an address that is shown once", async ({ page, user }) => {
  const work = await user.calls.createWork({
    title: "New order",
    goal: "Sum up what came in",
    event: "hook",
  });
  await page.goto(`/work?work=${work.id}`);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Make an address" }).click();
  const url = await dialog.getByLabel("Address", { exact: true }).inputValue();
  expect((await fetch(url, { method: "POST", body: "12 lamps" })).ok).toBe(true);
  expect((await fetch(`${url}x`, { method: "POST", body: "12 lamps" })).status).toBe(404);
  await runJobs(user, "%");
  await expect.poll(async () => (await user.calls.work(work.id)).recent.length).toBe(1);
  await page.goto(`/work?work=${work.id}`);
  await expect(dialog.getByRole("button", { name: "Make a new address" })).toBeVisible();
  await expect(dialog.getByLabel("Address", { exact: true })).toBeHidden();
});

test("a skill of their own, and one switched off", async ({ page, user }) => {
  await page.goto("/settings?tab=skills");
  await page.getByText("Teach me one").click();
  await page.getByRole("button", { name: "Learn it" }).click();
  await expect(page.getByRole("switch", { name: "Lab report" })).toBeChecked();
  await page.getByRole("switch", { name: "Short video content" }).click();
  await expect
    .poll(async () => (await user.calls.skills()).find((s) => s.slug === "short-video")!.enabled)
    .toBe(false);
  await page.goto("/work");
  await page.getByRole("button", { name: "Hand me work" }).click();
  const skill = page.getByRole("dialog").getByLabel("Skill");
  await expect(skill.getByRole("option", { name: "Lab report" })).toBeAttached();
  await expect(skill.getByRole("option", { name: "Short video content" })).toHaveCount(0);
});
