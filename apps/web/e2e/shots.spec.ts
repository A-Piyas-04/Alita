import { type Card, type Message, addDays } from "@alita/api-client";
import type { Page } from "@playwright/test";
import {
  at,
  computer,
  enter,
  fill,
  hear,
  live,
  newUser,
  runJobs,
  talks,
  test,
  today,
} from "./fixtures";

/** Pictures of every screen for a person to look at: `SHOTS=folder pnpm e2e shots`. */
const folder = process.env.SHOTS;
const SCREENS = [
  ["today", "/today"],
  ["chat", "/chat"],
  ["planner", "/planner"],
  ["agents", "/agents"],
  ["agent", "/agents/research"],
  ["life", "/life"],
  ["week", "/life?tab=week"],
  ["memory", "/memory"],
  ["activity", "/activity?tab=approvals"],
  ["everything", "/activity?tab=everything"],
  ["settings", "/settings"],
  ["voice", "/settings?tab=voice"],
  ["notifications", "/settings?tab=notifications"],
  ["you", "/settings?tab=profile"],
  ["profile", "/profile"],
  ["files", "/files"],
  ["connections", "/settings?tab=connections"],
  ["skills", "/settings?tab=skills"],
  ["ai", "/settings?tab=ai"],
  ["work", "/work"],
] as const satisfies [string, string][];

/** The demo brain works alone, so this is what a team leaves behind. */
const REASONS: Card = {
  type: "team",
  title: "How I got there",
  detail: "3 of my specialists looked at this at the same time.",
  lines: [
    ["Planning", "The shop needs 9 h this week and has 6 h of its own. Saturday morning is open."],
    ["Personal life", "Three late evenings in a row, and nothing planned with the family."],
    ["Monitoring", "The stock order is due Thursday and has slipped twice."],
  ].map(([label, after]) => ({ label: label!, before: null, after: after! })),
  actions: [],
  entity_id: null,
  undo_activity_id: null,
  state: null,
  answer: null,
};

test("pictures", async ({ browser }) => {
  test.skip(!folder, "Only when asked for");
  test.setTimeout(400_000);
  const user = await newUser();
  const { late } = await fill(user);
  await live(user);
  await user.calls.send({
    client_message_id: crypto.randomUUID(),
    text: "I have a meeting at 11 tomorrow, I need to write the report before Thursday, and call the bank",
  });
  await user.calls.createOwnReminder({ title: "Call the bank", at: at(1, "17:00") });
  await user.calls.createOwnReminder({
    title: "Take the pills",
    at: at(1, "08:00"),
    repeats: "daily",
  });
  const notes = [
    "Chapter seven: photosynthesis",
    "The light reactions happen in the thylakoid. The Calvin cycle happens in the stroma.",
    "Exam on Thursday, questions 4 to 9 matter most.",
  ].join("\n\n");
  const file = await user.calls.addFile(new Blob([notes]), "Biology notes.md");
  await user.calls.addFile(new Blob(["Item,Count\nRice,40\nLentils,12"]), "Stock for the shop.csv");
  await user.calls.addFile(new Blob(["Rent and deposit"]), "Lease.txt", { private: true });
  const feature = (await user.calls.tasks()).items.find((t) => t.title.includes("filters"))!;
  const { approval_id: approval } = await user.calls.recoverTask(late);
  const done = await user.calls.createWork({
    title: "What is on my plate",
    goal: "A short look at everything still open, with what is due first at the top.",
  });
  for (let i = 0; i < 6; i += 1) await runJobs(user, "work.%");
  await user.calls.createWork({
    title: "Solar cell news",
    goal: "What is new about perovskite solar cells since last week, five points, with links.",
    every: "week",
    at: "08:00",
    days: [1],
  });
  const hook = await user.calls.createWork({
    title: "New order in the shop",
    goal: "Sum up the order and say what is missing in stock.",
    event: "hook",
  });
  const life = await user.calls.life();
  const promise = (await user.calls.commitments())[0]!;
  const event = (await user.calls.planner(today(), addDays(today(), 3))).events[0]!;
  const memory = (await user.calls.memories())[0]!;
  const press = (name: string | RegExp) => (page: Page) =>
    page.getByRole("button", { name }).first().click();
  const MORE: [string, string, ((page: Page) => Promise<unknown>)?][] = [
    ["d-task", `/planner?task=${feature.id}`],
    [
      "d-task-more",
      `/planner?task=${feature.id}`,
      async (page) => {
        await page.getByRole("dialog").locator("summary").click();
        await page.getByLabel("How much of it a day?").scrollIntoViewIfNeeded();
      },
    ],
    ["d-event", `/planner?event=${event.id}`],
    ["d-promise", `/planner?promise=${promise.id}`],
    ["d-approval", `/activity?approval=${approval}`],
    ["d-decision", `/life?decision=${life.decisions[0]!.id}`],
    ["d-person", `/life?person=${life.people[0]!.id}`],
    ["d-rhythm", `/life?rhythm=${life.rhythms[0]!.id}`],
    ["d-file", `/files?file=${file.id}`],
    ["d-work", `/work?work=${done.id}`],
    ["d-work-hook", `/work?work=${hook.id}`, press(/^Make an? (new )?address/)],
    ["d-work-new", "/work", press("Hand me work")],
    ["d-memory", `/memory?memory=${memory.id}`],
    ["d-plan", "/today", press("Plan my day")],
    ["tasks", "/planner", press("Tasks")],
    ["promises", "/planner", press("Promises")],
    ["reminders", "/planner?tab=reminders"],
    [
      "attached",
      "/chat",
      async (page) => {
        await page
          .locator('input[type="file"]')
          .setInputFiles({ name: "Slides.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
        await page.getByRole("list", { name: "Goes with your message" }).waitFor();
        await press("Add a file, or show me something")(page);
      },
    ],
    [
      "tools",
      "/settings?tab=connections",
      async (page) => {
        await page.getByText("GitHub, not connected").click();
        await page.getByText("GitHub, not connected").scrollIntoViewIfNeeded();
      },
    ],
    [
      "devices",
      "/settings?tab=connections",
      (page) => page.getByRole("heading", { name: "Your devices" }).scrollIntoViewIfNeeded(),
    ],
    [
      "talking",
      "/planner",
      async (page) => {
        await page.keyboard.press("Control+.");
        await page.getByText("I'm listening").waitFor();
        await hear(page, "Could you move the workshop slides to the evening and", false);
      },
    ],
    [
      "talking-chat",
      "/chat",
      async (page) => {
        await press("Talk to ALITA")(page);
        await page.getByText("I'm listening").waitFor();
        await press("Brain dump")(page);
      },
    ],
    [
      "panels",
      "/chat",
      async (page) => {
        await page.getByLabel("Message to ALITA").fill("How does my week look?");
        await page.keyboard.press("Enter");
        await page.getByRole("region", { name: "Your next seven days" }).last().waitFor();
      },
    ],
    [
      "listening",
      "/chat",
      async (page) => {
        await press("Dictate")(page);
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
    const desk = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    await enter(desk, user);
    await talks(desk);
    await computer(desk);
    await desk.goto("/settings?tab=connections");
    await desk.getByRole("button", { name: "Add a folder" }).click();
    await desk.getByText("Folders I may look in").scrollIntoViewIfNeeded();
    await desk.screenshot({ path: `${folder}/computer-${theme}.png` });
    await desk.setViewportSize({ width: 400, height: 320 });
    await desk.goto("/float");
    await desk.waitForTimeout(400);
    await desk.screenshot({ path: `${folder}/float-${theme}.png` });
    await press("Talk to ALITA")(desk);
    await hear(desk, "Could you move the workshop slides to the evening and", false);
    await desk.screenshot({ path: `${folder}/float-talking-${theme}.png` });
    await desk.close();
    const stranger = await browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme: theme,
    });
    await stranger.goto("/sign-in");
    await stranger.screenshot({ path: `${folder}/sign-in-390-${theme}.png` });
    const newcomer = await newUser(false);
    await newcomer.calls.updateMe({ theme });
    await enter(stranger, newcomer);
    await stranger.goto("/welcome");
    await stranger.getByLabel("What should I call you?").waitFor();
    await stranger.screenshot({ path: `${folder}/welcome-390-${theme}.png`, fullPage: true });
    // Her first words, somebody thinking, and how she got to an answer.
    await stranger.getByLabel(/I've read this/).check();
    await stranger.getByRole("button", { name: "Start talking" }).click();
    await stranger.getByRole("button", { name: "Skip" }).waitFor();
    await stranger.waitForTimeout(600);
    await stranger.screenshot({ path: `${folder}/hello-390-${theme}.png` });
    let busy = ["planning", "goal", "personal_life", "monitoring"];
    await stranger.route("**/v1/agents/working", (route) =>
      route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: busy.map((agent) => ({ agent, status: "running" })),
      }),
    );
    await stranger.route(/\/v1\/chat(\/stream)?$/, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await stranger.waitForTimeout(5_000);
      await route.fallback();
    });
    await stranger.route("**/v1/conversations/*/messages*", async (route) => {
      const response = await route.fetch();
      const json = (await response.json()) as { items: Message[] };
      const last = json.items.at(-1);
      if (last?.reply_to) last.cards.push(REASONS);
      await route.fulfill({ response, json });
    });
    await stranger.getByLabel("Message to ALITA").fill("What should I do with my week?");
    await stranger.keyboard.press("Enter");
    await stranger.waitForTimeout(1_500);
    busy = ["goal", "monitoring"];
    await stranger.waitForTimeout(2_200);
    await stranger.screenshot({ path: `${folder}/team-390-${theme}.png` });
    busy = [];
    // The card is added to what the server sends, so it has to be asked again.
    await stranger.reload();
    await stranger.getByText("How I got there").click();
    await stranger.waitForTimeout(600);
    await stranger.screenshot({ path: `${folder}/reason-390-${theme}.png` });
    await stranger.close();
  }
});
