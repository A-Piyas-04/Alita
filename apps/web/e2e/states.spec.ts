import { API } from "./env";
import { at, enter, expect, fill, newUser, runJobs, talks, test } from "./fixtures";

const SCREENS = [
  "/today",
  "/chat",
  "/planner",
  "/agents",
  "/life",
  "/memory",
  "/activity",
  "/activity?tab=everything",
  "/activity?tab=notifications",
  "/settings",
];

test("offline: what's loaded stays, and a message waits and goes once", async ({
  page,
  user,
  context,
}) => {
  await fill(user);
  await page.goto("/chat");
  await expect(page.getByLabel("Message to ALITA")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/You're offline/)).toBeVisible();
  await page.getByLabel("Message to ALITA").fill("Buy milk tomorrow");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Buy milk tomorrow")).toBeVisible();
  expect((await user.calls.tasks()).items.some((t) => t.title === "Buy milk")).toBe(false);
  await context.setOffline(false);
  await expect(page.getByRole("listitem").filter({ hasText: "Buy milk" }).last()).toContainText(
    /tomorrow/i,
  );
  await expect
    .poll(async () => (await user.calls.tasks()).items.filter((t) => t.title === "Buy milk").length)
    .toBe(1);
});

test("while she thinks, the conversation says so", async ({ page, user }) => {
  // The demo brain has no second gear, so this one looks like the real thing.
  const usage = await user.calls.usage();
  await page.route(`${API}/v1/ai/usage`, (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { ...usage, status: { state: "ready" } },
    }),
  );
  let answer = () => undefined as void;
  const held = new Promise<void>((done) => (answer = done));
  await page.route(`${API}/v1/chat`, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.fallback();
  });
  await page.goto("/chat");
  await page.getByLabel("Message to ALITA").fill("Help me decide between two jobs\nA\nB");
  const harder = page.getByRole("button", { name: "Think harder" });
  await harder.click();
  await expect(harder).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Send" }).click();
  const thinking = page.getByRole("listitem").filter({ hasText: "Thinking hard about this one" });
  await expect(thinking).toBeInViewport();
  await expect(thinking).toContainText("up to a minute");
  await expect(thinking).toContainText(/\d s/);
  const box = await page.getByLabel("Message to ALITA").boundingBox();
  expect(box!.height).toBeLessThan(60);
  answer();
  await expect(thinking).toBeHidden();
  await expect(page.getByText("Help me decide between two jobs")).toBeVisible();
});

test("out of quota: she says when she's back, and everything else works", async ({
  page,
  user,
}) => {
  const usage = await user.calls.usage();
  const message = "I'm out of AI for today. I'm back at 2 PM. Everything else works.";
  await page.route(`${API}/v1/ai/usage`, (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { ...usage, status: { state: "out_of_quota", message, back_at: at(1, "14:00") } },
    }),
  );
  await page.goto("/planner");
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByRole("button", { name: /She'll answer later/ })).toBeVisible();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.getByLabel("Add a task").fill("Water the plants");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Mark “Water the plants” as done" })).toBeVisible();
});

test("trouble: every screen says what happened and offers another try", async ({ page, user }) => {
  void user;
  let broken = true;
  await page.route(`${API}/v1/**`, (route) => {
    if (!broken || /\/me$/.test(route.request().url())) return route.fallback();
    return route.fulfill({
      status: 500,
      headers: { "access-control-allow-origin": "*" },
      json: { error: { code: "internal", message: "Something broke on my side. Try again." } },
    });
  });
  for (const path of SCREENS.filter((p) => !["/settings", "/chat"].includes(p))) {
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByText("Something broke on my side. Try again.").first()).toBeVisible();
    await expect(main.getByRole("button", { name: "Try again" }).first()).toBeVisible();
  }
  broken = false;
  await page.getByRole("main").getByRole("button", { name: "Try again" }).first().click();
  await expect(page.getByText("No notifications yet")).toBeVisible();
});

test("trouble inside a dialog is said there, not behind it", async ({ page, user }) => {
  const { late } = await fill(user);
  await page.goto(`/planner?task=${late}`);
  const form = page.getByRole("dialog", { name: "Task" });
  await expect(form).toBeVisible();
  await page.route(`${API}/v1/**`, (route) =>
    route.request().method() === "GET"
      ? route.fallback()
      : route.fulfill({
          status: 500,
          headers: { "access-control-allow-origin": "*" },
          json: { error: { code: "internal", message: "Something broke on my side." } },
        }),
  );
  await form.getByRole("button", { name: "I couldn't finish it" }).click();
  await expect(form.getByText("Something broke on my side.")).toBeInViewport();
  // On top for real: something behind the dialog couldn't be pressed.
  await form.getByRole("button", { name: "Close this note" }).click();
  await expect(form.getByText("Something broke on my side.")).toBeHidden();
});

test("empty: a new person sees what each place is for", async ({ page, user }) => {
  void user;
  for (const [path, words] of [
    ["/today", "Tell me what's on your plate."],
    ["/activity", "Nothing needs you."],
    ["/activity?tab=notifications", "No notifications yet."],
    ["/memory", /remember/i],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("main").getByText(words).first()).toBeVisible();
  }
});

test("the microphone: denied, or missing altogether", async ({ page, user }) => {
  void user;
  await talks(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "Talk to ALITA" }).click();
  await page.evaluate(() =>
    (window as unknown as { fail: (e: string) => void }).fail("not-allowed"),
  );
  await expect(page.getByText(/I need the microphone for that/)).toBeVisible();
  await page.evaluate(() => {
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition", "MediaRecorder"])
      Object.defineProperty(window, name, { value: undefined, configurable: true });
  });
  await page.getByRole("button", { name: "Talk to ALITA" }).click();
  await expect(page.getByText("Typing works.", { exact: false })).toBeVisible();
});

test("two screens agree within three seconds", async ({ page, user, browser }) => {
  await page.goto("/planner");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.getByLabel("Add a task")).toBeVisible();
  const other = await browser.newPage();
  await enter(other, user);
  await other.goto("/planner");
  await other.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(other.getByLabel("Add a task")).toBeVisible();
  // Until the live line is up there is nothing to measure.
  await other.waitForTimeout(3000);
  await page.getByLabel("Add a task").fill("Return the library books");
  await page.keyboard.press("Enter");
  await expect(
    other.getByRole("button", { name: "Mark “Return the library books” as done" }),
  ).toBeVisible({ timeout: 3000 });
  await other.close();
});

test("a new person is talking to ALITA within a minute", async ({ page }) => {
  await enter(page, await newUser(false));
  await page.goto("/today");
  await expect(page).toHaveURL(/welcome/);
  await page.getByLabel("What should I call you?").fill("Mina");
  await expect(page.getByRole("button", { name: "Start talking" })).toBeDisabled();
  await page.getByLabel(/I've read this/).check();
  await page.getByRole("button", { name: "Start talking" }).click();
  await expect(page).toHaveURL(/chat/);
  await expect(page.getByLabel("Message to ALITA")).toBeFocused();
  // She speaks first, and asks instead of guessing.
  await expect(page.getByText(/Hi Mina, I'm ALITA/)).toBeVisible();
  const first = page.getByRole("button", { name: "Skip" });
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByText("Skipped", { exact: true })).toBeVisible();
});

test("signing up, signing out and signing in", async ({ page }) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`;
  await page.goto("/planner");
  await expect(page).toHaveURL(/sign-in/);
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("What should I call you?").fill("Mina");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/welcome/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/welcome/);
});

test("your data is yours: a copy to keep, and a way out", async ({ page, user }) => {
  await fill(user);
  await runJobs(user, "memory.embed");
  await page.goto("/settings?tab=privacy");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download|Export/ }).click();
  expect((await file).suggestedFilename()).toMatch(/alita.*\.json/);
  await page.getByRole("button", { name: /Delete my account/ }).click();
  const sure = page.getByRole("button", { name: "Delete my account" });
  await expect(sure).toBeDisabled();
  await page.getByLabel(/to go on/).fill("delete everything");
  await sure.click();
  await expect(page).toHaveURL(/sign-in/);
  await expect(user.calls.me()).rejects.toThrow();
});
