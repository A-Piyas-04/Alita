import type { Page } from "@playwright/test";
import { expect, fill, test } from "./fixtures";

/** Every move has its own animation, and nothing of it stays behind. */
test.use({ contextOptions: { reducedMotion: "no-preference" } });

/** Writes down what was animated away, and every time light and dark change places. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver((changes) => {
      for (const change of changes) {
        for (const node of change.addedNodes)
          if (node instanceof HTMLElement && node.classList.contains("ghost")) {
            const way = document.documentElement.dataset.way;
            const kind = [...node.classList].filter((c) => c !== "ghost").join(" ");
            seen.push(kind === "page-out" ? `page ${way}` : kind);
            if (!node.inert || node.getAttribute("aria-hidden") !== "true")
              seen.push(`${kind} can still be reached`);
          }
        if (
          change.attributeName === "data-spreading" &&
          "spreading" in document.documentElement.dataset
        )
          seen.push("light spreads");
      }
    }).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-spreading"],
    });
  });

const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));

/** Does it, waits until it's over, and says which moves there were. */
async function during(page: Page, act: () => Promise<unknown>, move: string) {
  await seen(page);
  await act();
  const all: string[] = [];
  const moved = (m: string) => m === move;
  await expect(async () => {
    all.push(...(await seen(page)));
    expect(all.some(moved) || all, move).toBe(true);
  }).toPass({ timeout: 8000 });
  await expect(page.locator(".ghost")).toHaveCount(0);
  expect(all.filter((m) => m.includes("reached"))).toEqual([]);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide, "nothing sticks out sideways").toBeLessThanOrEqual(0);
}

test("pages, tabs, dialogs, notes and light all move, each their own way", async ({
  page,
  user,
}) => {
  await fill(user);
  await watch(page);
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Next" })).toBeVisible();
  const go = (name: string) => () => page.getByRole("link", { name, exact: true }).first().click();
  const press = (name: string | RegExp) => () => page.getByRole("button", { name }).first().click();

  await during(page, go("Planner"), "page next");
  await during(page, press("Tasks"), "swap-out swap-out-next");
  await during(page, press("Calendar"), "swap-out swap-out-back");
  await during(page, go("Today"), "page back");
  await during(page, () => page.goBack(), "page next");

  await during(page, go("Agents"), "page next");
  await during(page, () => page.getByRole("link", { name: /Research/ }).click(), "page in");
  await during(page, () => page.goBack(), "page out");

  await during(page, go("Memory"), "page back");
  await press("Remember something")();
  await expect(page.getByRole("dialog")).toBeVisible();
  await during(page, () => page.keyboard.press("Escape"), "box-out");
  await expect(page.getByRole("button", { name: "Remember something" })).toBeFocused();

  await during(page, press(/^Chat with ALITA/), "note-out");
  await during(page, press("Hide the chat"), "panel-out");

  await go("Planner")();
  await press("Tasks")();
  await page.getByRole("button", { name: "Mark “Call Nadia” as done" }).waitFor();
  await during(page, press("Mark “Call Nadia” as done"), "row-out");

  const theme = () => page.locator("html").getAttribute("data-theme");
  const before = await theme();
  await seen(page);
  await page.getByRole("button", { name: /^Switch to/ }).click();
  await expect.poll(() => theme()).not.toBe(before);
  expect(await seen(page)).toContain("light spreads");
  await expect(page.locator("html[data-spreading]")).toHaveCount(0);
});

test("someone who asked for less motion gets none", async ({ page, user }) => {
  await fill(user);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watch(page);
  await page.goto("/today");
  await expect(page.getByRole("heading", { name: "Next" })).toBeVisible();
  await page.getByRole("link", { name: "Planner", exact: true }).first().click();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.getByRole("button", { name: "Task", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "New task" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /^Switch to/ }).click();
  await page.waitForTimeout(300);
  expect(await seen(page)).toEqual([]);
});

test("every kind of new thing opens its form", async ({ page, user }) => {
  await fill(user);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const opens = async (title: string) => {
    await expect(page.getByRole("dialog", { name: title })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await page.goto("/planner");
  await press("Event");
  await opens("New event");
  await press("Tasks");
  await press("Task");
  await opens("New task");
  await press("Promises");
  await press("Promise");
  await opens("New promise");
  await page.goto("/life");
  for (const one of ["Role", "Goal", "Project", "Person", "Habit", "Decision", "Area"]) {
    await press("Add");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`^${one}`) })
      .click();
    await opens(`New ${one.toLowerCase()}`);
  }
});
