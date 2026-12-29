import { API } from "./env";
import { expect, live, runJobs, test } from "./fixtures";

test("her question is answered with one tap from Today, and she takes it from there", async ({
  page,
  user,
}) => {
  const [question] = (await user.calls.today()).questions;
  await page.goto("/today");
  const section = page.getByRole("region", { name: "I'd like to know" });
  await expect(section).toContainText(question!.question);
  await section.getByRole("button", { name: question!.options[0], exact: true }).click();
  const chat = page.getByRole("complementary").or(page.getByRole("log"));
  await expect(chat.getByText(question!.options[0]!, { exact: true }).last()).toBeVisible();
  await expect(chat.getByText(/^Answered: /)).toBeVisible();
  await expect
    .poll(async () => (await user.calls.today()).questions.map((q) => q.id))
    .not.toContain(question!.id);
});

test("an ordinary week with a job of its own, changed and taken back", async ({ page, user }) => {
  await page.goto("/life?tab=week");
  await expect(page.getByText(/I don't know your ordinary week yet/)).toBeVisible();
  await page.getByRole("button", { name: "Add a time" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("What do you call this time?").fill("Shop evenings");
  await form.getByLabel("Which job or role?").fill("Family shop");
  await form.getByLabel("From").fill("18:00");
  await form.getByLabel("Until").fill("22:00");
  await form.getByRole("button", { name: "Add time in my week" }).click();
  const times = page.getByRole("region", { name: "Your times" });
  await expect(times).toContainText("Mon to Fri, 6 PM to 10 PM");
  await expect(times).toContainText("Only for Family shop");
  expect((await user.calls.life()).responsibilities.map((r) => r.title)).toContain("Family shop");

  await times.getByRole("button", { name: /Shop evenings/ }).click();
  await form.getByLabel("What may I plan in it?").selectOption("none");
  await expect(form.getByLabel("Which job or role?")).toBeHidden();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(times).toContainText("Kept free");

  await times.getByRole("button", { name: /Shop evenings/ }).click();
  await form.getByRole("button", { name: "Take it out of my week" }).click();
  await expect(times).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(times).toContainText("Shop evenings");
});

test("she asks how planned work went, and plans again what didn't happen", async ({
  page,
  user,
}) => {
  const task = await live(user);
  await page.goto("/today");
  const section = page.getByRole("region", { name: "How did it go?" });
  await expect(section).toContainText("Prepare the tutoring notes");
  await section.getByRole("button", { name: "Didn't get to it" }).click();
  await expect(section).toBeHidden();
  expect((await user.calls.task(task)).status).not.toBe("done");
  await page.getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(/chat/);
  await expect(page.getByRole("log")).toContainText(/tutoring notes/);
});

test("what she brings up is said on whatever screen you're on", async ({ page, user }) => {
  await live(user);
  await page.goto("/memory");
  await expect(page.getByRole("heading", { name: "Memory" })).toBeVisible();
  // Until the first look, everything counts as already known.
  await page.waitForResponse((r) => r.url().includes("/v1/notifications") && r.ok());
  await runJobs(user, "brief.morning");
  await expect(page.getByRole("status").getByRole("link", { name: "Open" })).toBeVisible();
});

test("you can see who is thinking", async ({ page, user }) => {
  void user;
  const cors = { "access-control-allow-origin": "*" };
  let busy = ["planning", "goal"];
  await page.route(`${API}/v1/agents/working`, (route) =>
    route.fulfill({ headers: cors, json: busy.map((agent) => ({ agent, status: "running" })) }),
  );
  let answer = () => undefined as void;
  const held = new Promise<void>((done) => (answer = done));
  await page.route(`${API}/v1/chat/stream`, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.fallback();
  });
  await page.goto("/chat");
  await page.getByLabel("Message to ALITA").fill("What should my week look like?");
  await page.keyboard.press("Enter");
  const team = page.getByRole("list", { name: "Looking at this" });
  await expect(page.getByText("Asking my team")).toBeVisible();
  await expect(team.getByRole("listitem")).toHaveText(["Planning", "Goals"]);
  busy = [];
  await expect(page.getByText("Weighing what they said")).toBeVisible();
  await expect(team.getByRole("img", { name: "Done:" })).toHaveCount(2);
  answer();
  await expect(team).toBeHidden();
});
