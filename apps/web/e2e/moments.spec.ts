import { at, expect, fill, hear, runJobs, talks, test } from "./fixtures";

test("the voice dump: ramble, and watch it become a day you can edit or undo", async ({
  page,
  user,
}) => {
  await talks(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "Talk to ALITA" }).click();
  const sheet = page.getByRole("dialog", { name: "I'm listening" });
  await hear(page, "I have a meeting at 11 tomorrow, I need to", false);
  await expect(sheet).toContainText("I have a meeting at 11 tomorrow");
  await hear(
    page,
    "I have a meeting at 11 tomorrow, I need to write the report before Thursday, and call the bank",
  );
  await sheet.getByText("Done", { exact: true }).click();
  // The transcript can still be corrected before it goes.
  const box = page.getByLabel("Message to ALITA");
  await expect(box).toHaveValue(/write the report/);
  await box.press("End");
  await box.pressSequentially(" today");
  await page.getByRole("button", { name: "Send" }).click();

  const card = (title: string) =>
    page
      .getByRole("listitem")
      .filter({ hasText: new RegExp(`^${title}`) })
      .last();
  await expect(card("Write the report")).toBeVisible();
  await expect(card("Meeting")).toContainText("Tomorrow at 11 AM");
  const [event] = (
    await user.calls.planner(at(1, "00:00").slice(0, 10), at(1, "12:00").slice(0, 10))
  ).events;
  expect(event?.title).toBe("Meeting");

  // Edit in place.
  await card("Call the bank").getByRole("button", { name: "Edit" }).click();
  const form = page.getByRole("dialog", { name: "Task" });
  await form.getByLabel("What needs doing?").fill("Call the bank about the card");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toBeHidden();
  await expect
    .poll(async () => (await user.calls.tasks()).items.map((t) => t.title))
    .toContain("Call the bank about the card");

  // Undo in place.
  await card("Write the report").getByRole("button", { name: "Undo" }).click();
  await expect(card("Write the report")).toContainText("Undone");
  expect((await user.calls.tasks()).items.map((t) => t.title)).not.toContain("Write the report");
});

test("the recovery: a real slot, the promise at risk, and the message ready", async ({
  page,
  user,
}) => {
  const { late } = await fill(user);
  const [before] = (await user.calls.commitments()).filter((c) => c.task_id === late);
  await page.goto(`/planner?task=${late}`);
  await page.getByRole("button", { name: "I couldn't finish it" }).click();
  // Either a new slot first, or straight to the message when the slot is already there.
  const read = page.getByRole("button", { name: "Read the message" });
  const approve = page.getByRole("button", { name: "Approve the message" });
  await expect(read.or(approve)).toBeVisible();
  if (await read.isVisible()) await read.click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue(/Hi Farhan/);
  await approve.click();

  const send = page.getByRole("dialog", { name: "Message to Farhan" });
  await send.getByRole("button", { name: "Copy" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Hi Farhan");
  await send.getByRole("button", { name: "I sent it" }).click();
  await expect(page.getByText("I'll keep an eye on the answer")).toBeVisible();

  // Sending an offer is not an agreement: the promised date hasn't moved.
  const [after] = (await user.calls.commitments()).filter((c) => c.task_id === late);
  expect(after!.promised_due_at).toBe(before!.promised_due_at);
  expect(after!.proposed_due_at).toBeTruthy();
  await page.goto(`/planner?promise=${after!.id}`);
  await expect(page.getByText(/Until Farhan agrees/)).toBeVisible();
});

test("the nudge that's right: it names what decides today, and opens it", async ({
  page,
  user,
}) => {
  await fill(user);
  await runJobs(user, "brief.morning");
  await runJobs(user, "signals.scan");
  await page.goto("/today");
  const nudge = "You promised Farhan Workshop slides";
  await expect(page.getByRole("main").locator("header").getByText(nudge)).toBeVisible();
  await expect(page.getByRole("region", { name: "Needs you" }).getByText(nudge)).toBeVisible();
  await page.getByRole("link", { name: /^Notifications, \d/ }).click();
  await page.getByRole("button", { name: /You promised Farhan Workshop slides/ }).click();
  await expect(page).toHaveURL(/today/);
  await page.getByRole("button", { name: "Find a slot" }).click();
  await expect(page.getByRole("dialog", { name: /what I found|Message to Farhan/ })).toBeVisible();
});
