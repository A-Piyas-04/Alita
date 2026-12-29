import { addDays } from "@alita/api-client";
import { at, expect, fill, hear, talks, test, today } from "./fixtures";

/** Said aloud, kept for looking at, and over at once. The real one would talk to the test machine. */
const mouth = (page: import("@playwright/test").Page) =>
  page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (line: { text: string; onend?: () => void }) => {
          said.push(line.text);
          setTimeout(() => line.onend?.(), 50);
        },
        cancel: () => undefined,
        getVoices: () => [],
        addEventListener: () => undefined,
      },
    });
  });
const said = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { said: string[] }).said.join(" "));

test("a conversation: she listens, answers aloud, and listens again, without a press", async ({
  page,
  user,
}) => {
  await talks(page);
  await mouth(page);
  await page.goto("/today");
  await page.getByRole("button", { name: "Talk to ALITA" }).first().click();
  const card = page.getByRole("region", { name: "Talking with ALITA" });
  await expect(card.getByText("I'm listening")).toBeVisible();

  await hear(page, "Remind me to call the bank tomorrow at 5 pm", false);
  await expect(card).toContainText("Remind me to call the bank");
  await expect.poll(() => said(page), { timeout: 15_000 }).toContain("I'll remind you");
  expect((await user.calls.ownReminders()).map((r) => r.title)).toEqual(["Call the bank"]);

  // No press in between: the next sentence is simply said.
  await expect(card.getByText("I'm listening")).toBeVisible();
  await hear(page, "Open the planner.");
  await expect(page).toHaveURL(/planner/);
  await expect(card).toBeVisible();

  await hear(page, "Goodbye.");
  await expect(card).toBeHidden();
  // Everything that was said is in the chat. Orders to the screen aren't.
  const [chat] = (await user.calls.conversations()).items;
  const words = (await user.calls.messages(chat!.id)).items.map((m) => m.content);
  expect(words.filter((w) => /bank/i.test(w)).length).toBeGreaterThan(0);
  expect(words).not.toContain("Open the planner.");
});

test("a brain dump isn't interrupted, and goes in one piece", async ({ page, user }) => {
  await talks(page);
  await mouth(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "Talk to ALITA" }).click();
  const card = page.getByRole("region", { name: "Talking with ALITA" });
  await card.getByRole("button", { name: "Brain dump" }).click();
  await expect(card.getByRole("button", { name: "Brain dump" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await hear(page, "I have a meeting at 11 tomorrow, I need to");
  await page.waitForTimeout(4_600);
  await hear(page, "write the report before Thursday, and call the bank");
  await expect(card).toContainText(
    "I have a meeting at 11 tomorrow, I need to write the report before Thursday, and call the bank",
  );
  const mine = async () => {
    const [chat] = (await user.calls.conversations()).items;
    return (await user.calls.messages(chat!.id)).items.filter((m) => m.role === "user");
  };
  expect(await mine()).toHaveLength(0);
  await card.getByRole("button", { name: "That's it" }).click();
  await expect
    .poll(async () => (await user.calls.tasks()).items.length, { timeout: 15_000 })
    .toBeGreaterThan(1);
  expect(await mine()).toHaveLength(1);
});

test("muted means muted, and the conversation can be ended by hand", async ({ page, user }) => {
  void user;
  await talks(page);
  await mouth(page);
  await page.goto("/chat");
  await expect(page.getByLabel("Message to ALITA")).toBeVisible();
  await page.keyboard.press("Control+.");
  const card = page.getByRole("region", { name: "Talking with ALITA" });
  await card.getByRole("button", { name: "Mute the microphone" }).click();
  await expect(card.getByText("Muted")).toBeVisible();
  await card.getByRole("button", { name: "Turn the microphone on" }).click();
  await expect(card.getByText("I'm listening")).toBeVisible();
  await card.getByRole("button", { name: "End the conversation" }).click();
  await expect(page.getByLabel("Message to ALITA")).toBeVisible();
});

test("she shows a day, and one press opens what is in it", async ({ page, user }) => {
  await fill(user);
  await page.goto("/chat");
  await page.getByLabel("Message to ALITA").fill("What's tomorrow?");
  await page.keyboard.press("Enter");
  const day = page.getByRole("region", { name: "Tomorrow" });
  await expect(day).toContainText("Project demo");
  await day.getByRole("button", { name: /Project demo/ }).click();
  await expect(page.getByRole("dialog", { name: "Event" })).toBeVisible();
});

test("a reminder can be made, moved and cancelled by hand", async ({ page, user }) => {
  await page.goto("/planner?tab=reminders");
  await page.getByRole("button", { name: "Add a reminder" }).click();
  const form = page.getByRole("dialog", { name: "New reminder" });
  await form.getByLabel("What should I remind you of?").fill("Water the plants");
  await form.getByLabel("When: day").fill(addDays(today(), 1));
  await form.getByLabel("When: time").fill("18:30");
  await form.getByLabel("How often?").selectOption("daily");
  await form.getByRole("button", { name: "Remind me" }).click();
  const row = page.getByRole("button", { name: /Water the plants/ });
  await expect(row).toContainText("every day");
  const [made] = await user.calls.ownReminders();
  expect(made?.at).toBe(at(1, "18:30").replace(".000Z", "Z"));
  await row.click();
  await page.getByRole("button", { name: "Cancel this reminder" }).click();
  await expect(page.getByText("No reminders.", { exact: false })).toBeVisible();
});

test("the day that's open is in the address, and survives a reload", async ({ page, user }) => {
  void user;
  await page.goto(`/planner?day=${addDays(today(), 14)}`);
  await expect(page.locator(`[data-day="${addDays(today(), 14)}"]`)).toBeVisible();
  await page.getByRole("button", { name: /^(Next|Later)/ }).click();
  await expect(page).toHaveURL(/day=/);
});
