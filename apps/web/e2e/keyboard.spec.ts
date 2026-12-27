import { addDays } from "@alita/api-client";
import { at, expect, fill, test, today } from "./fixtures";

test("everything is reachable without a mouse", async ({ page, user }) => {
  await fill(user);
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Next" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to the content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();

  // Talk from anywhere.
  await page.keyboard.press("Control+k");
  await expect(page.getByLabel("Message to ALITA")).toBeFocused();
  await page.keyboard.type("Pay the rent on Friday");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listitem").filter({ hasText: "Pay the rent" }).last()).toBeVisible();

  // Open, change and leave a dialog, and end up where you were.
  await page.goto("/planner");
  const event = page.getByRole("button", { name: /^Project demo 10 AM/ });
  await event.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Event" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("What is it?").fill("Project demo for Rafi");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  const renamed = page.getByRole("button", { name: /^Project demo for Rafi/ });
  await expect(renamed).toBeVisible();
  await renamed.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(renamed).toBeFocused();
});

test("dragging moves an event, and a task from the list gets a place", async ({ page, user }) => {
  const day = addDays(today(), 1);
  const event = await user.calls.createEvent({
    title: "Lab visit",
    starts_at: at(1, "10:00"),
    ends_at: at(1, "11:00"),
  });
  const task = await user.calls.createTask({ title: "Read the paper", estimate_minutes: 60 });
  await page.goto("/planner");
  await expect(page.getByRole("region", { name: "Calendar" })).toBeVisible();
  const column = page.locator(`[data-day="${day}"]`);
  if (!(await column.count())) await page.getByRole("button", { name: /^(Next|Later)/ }).click();
  const thing = page.getByRole("button", { name: /^Lab visit/ });
  await thing.scrollIntoViewIfNeeded();
  const box = (await thing.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + 40, { steps: 4 });
  await page.mouse.move(box.x + 10, box.y + 10 + 104, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => (await user.calls.event(event.id)).starts_at)
    .toBe(at(1, "12:00").replace(".000Z", "Z"));

  const item = page.getByRole("button", { name: /^Read the paper/ });
  const from = (await item.boundingBox())!;
  const to = (await column.boundingBox())!;
  const area = (await page.getByRole("region", { name: "Calendar" }).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, area.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await user.calls.planner(day, day)).blocks.map((b) => b.task_id))
    .toContain(task.id);
});
