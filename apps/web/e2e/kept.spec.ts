import { addDays } from "@alita/api-client";
import { TZ, expect, hear, talks, test, today } from "./fixtures";

test("what was said survives a cancel and a reload", async ({ page, user }) => {
  void user;
  await talks(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "Dictate" }).click();
  await hear(page, "Remind me to call the landlord");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/You said “Remind me to call the landlord”/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Bring it back" }).click();
  await expect(page.getByLabel("Message to ALITA")).toHaveValue("Remind me to call the landlord");
  await expect(page.getByRole("button", { name: "Bring it back" })).toBeHidden();
});

test("a very long message arrives whole, in parts", async ({ page, user }) => {
  await page.goto("/chat");
  const long = `${"I thought about the garden and the kitchen today. ".repeat(500)}The end.`;
  await page.getByLabel("Message to ALITA").fill(long);
  await expect(page.getByText(/goes in 2 parts/)).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect
    .poll(
      async () => {
        const [chat] = (await user.calls.conversations()).items;
        if (!chat) return "";
        const { items } = await user.calls.messages(chat.id);
        return items
          .filter((m) => m.role === "user")
          .map((m) => m.content)
          .join(" ");
      },
      { timeout: 20_000 },
    )
    .toBe(long);
});

test("signing out warns about what hasn't been sent", async ({ page, user }) => {
  void user;
  await page.goto("/chat");
  await expect(page.getByLabel("Message to ALITA")).toBeVisible();
  await page.route(/\/v1\/chat(\/stream)?$/, (route) => route.abort());
  await page.getByLabel("Message to ALITA").fill("Not there yet");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Not there yet")).toBeVisible();
  await page.goto("/settings?tab=privacy");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByText(/One message hasn't reached me yet/)).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await expect(page.getByRole("button", { name: "Sign out anyway" })).toBeHidden();
});

test("a new event starts on the day that is open", async ({ page, user }) => {
  void user;
  await page.goto("/planner");
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: "Event", exact: true }).click();
  const shown = await page.getByLabel("Starts: day").inputValue();
  expect(shown >= addDays(today(), 5), `${shown} in ${TZ}`).toBe(true);
});

test("a forgotten password gets a link, without saying who has an account", async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await expect(page.getByLabel("Password")).toBeHidden();
  await page.getByLabel("Email").fill("nobody@example.com");
  await page.getByRole("button", { name: "Send me a link" }).click();
  await expect(page.getByText(/If there's an account for that address/)).toBeVisible();
  await page.close();
});
