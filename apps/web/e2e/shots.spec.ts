import { addDays } from "@alita/api-client";
import type { Page } from "@playwright/test";
import { enter, fill, hear, newUser, runJobs, talks, test, today } from "./fixtures";

/** Pictures of every screen for a person to look at: `SHOTS=folder pnpm e2e shots`. */
const folder = process.env.SHOTS;
const SCREENS = [
  ["today", "/today"],
  ["chat", "/chat"],
  ["planner", "/planner"],
  ["agents", "/agents"],
  ["agent", "/agents/research"],
  ["life", "/life"],
  ["memory", "/memory"],
  ["activity", "/activity?tab=approvals"],
  ["everything", "/activity?tab=everything"],
  ["settings", "/settings"],
  ["voice", "/settings?tab=voice"],
  ["profile", "/profile"],
] as const satisfies [string, string][];

test("pictures", async ({ browser }) => {
  test.skip(!folder, "Only when asked for");
  test.setTimeout(400_000);
  const user = await newUser();
  const { late } = await fill(user);
  await user.calls.send({
    client_message_id: crypto.randomUUID(),
    text: "I have a meeting at 11 tomorrow, I need to write the report before Thursday, and call the bank",
  });
  const feature = (await user.calls.tasks()).items.find((t) => t.title.includes("filters"))!;
  const { approval_id: approval } = await user.calls.recoverTask(late);
  const life = await user.calls.life();
  const promise = (await user.calls.commitments())[0]!;
  const event = (await user.calls.planner(today(), addDays(today(), 3))).events[0]!;
  const memory = (await user.calls.memories())[0]!;
  const press = (name: string | RegExp) => (page: Page) =>
    page.getByRole("button", { name }).first().click();
  const MORE: [string, string, ((page: Page) => Promise<unknown>)?][] = [
    ["d-task", `/planner?task=${feature.id}`],
    ["d-event", `/planner?event=${event.id}`],
    ["d-promise", `/planner?promise=${promise.id}`],
    ["d-approval", `/activity?approval=${approval}`],
    ["d-decision", `/life?decision=${life.decisions[0]!.id}`],
    ["d-person", `/life?person=${life.people[0]!.id}`],
    ["d-memory", `/memory?memory=${memory.id}`],
    ["d-plan", "/today", press("Plan my day")],
    ["tasks", "/planner", press("Tasks")],
    ["promises", "/planner", press("Promises")],
    [
      "listening",
      "/chat",
      async (page) => {
        await press(/^Talk to ALITA/)(page);
        await hear(page, "I have a demo tomorrow at eleven and I still need to finish the slides");
      },
    ],
  ];
  await runJobs(user);
  const only = process.env.ONLY?.split(",");
  for (const theme of ["dark", "light"] as const) {
    await user.calls.updateMe({ theme });
    for (const width of [390, 768, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: width === 390 ? 844 : 900 },
        timezoneId: "Asia/Dhaka",
      });
      await enter(page, user);
      await talks(page);
      for (const [name, path, act] of [...SCREENS, ...(width === 768 ? [] : MORE)]) {
        if (only && !only.includes(name)) continue;
        await page.goto(path);
        await page.waitForLoadState("networkidle").catch(() => undefined);
        await act?.(page);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${folder}/${name}-${width}-${theme}.png` });
      }
      await page.close();
    }
    const stranger = await browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme: theme,
    });
    await stranger.goto("/sign-in");
    await stranger.screenshot({ path: `${folder}/sign-in-390-${theme}.png` });
    await enter(stranger, await newUser(false));
    await stranger.goto("/welcome");
    await stranger.getByLabel("What should I call you?").waitFor();
    await stranger.screenshot({ path: `${folder}/welcome-390-${theme}.png`, fullPage: true });
    await stranger.close();
  }
});
