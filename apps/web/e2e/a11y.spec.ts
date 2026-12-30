import AxeBuilder from "@axe-core/playwright";
import { enter, expect, fill, newUser, test } from "./fixtures";

const SCREENS = [
  "/today",
  "/chat",
  "/planner",
  "/planner?tab=tasks",
  "/planner?tab=promises",
  "/agents",
  "/agents/research",
  "/life",
  "/life?tab=decisions",
  "/life?tab=chapters",
  "/memory",
  "/activity",
  "/activity?tab=everything",
  "/activity?tab=notifications",
  "/settings",
  "/settings?tab=voice",
  "/settings?tab=notifications",
  "/settings?tab=autonomy",
  "/settings?tab=calendar",
  "/settings?tab=ai",
  "/settings?tab=connections",
  "/settings?tab=skills",
  "/settings?tab=privacy",
  "/files",
  "/work",
  "/profile",
  "/float",
];

test("axe finds nothing wrong, in the dark or the light", async ({ page }) => {
  test.setTimeout(240_000);
  const user = await newUser();
  const { feature, late } = await fill(user);
  const { approval_id } = await user.calls.recoverTask(late);
  await user.calls.send({ client_message_id: crypto.randomUUID(), text: "Call the bank tomorrow" });
  const promise = (await user.calls.commitments())[0]!;
  const dialogs = [
    `/planner?task=${feature}`,
    `/planner?promise=${promise.id}`,
    `/activity?approval=${approval_id}`,
  ];
  await page.goto("/sign-in");
  const check = async (where: string) => {
    const found = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    const problems = found.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => `${n.html} ${n.failureSummary}`).join(" ")}`,
    );
    expect.soft(problems, where).toEqual([]);
  };
  await check("/sign-in");
  await enter(page, user);
  for (const theme of ["dark", "light"] as const) {
    await user.calls.updateMe({ theme });
    for (const path of [...SCREENS, ...dialogs]) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await expect(page.getByRole("status", { name: /^(Loading|Opening)/ })).toHaveCount(0);
      if (dialogs.includes(path)) await expect(page.getByRole("dialog")).toBeVisible();
      await check(`${path}, ${theme}`);
    }
  }
});
