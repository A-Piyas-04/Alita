import { API, WEB } from "./env";
import { expect, runJobs, test } from "./fixtures";

const NOTES = "Photosynthesis happens in the chloroplast. The exam is on chapter seven.";
const notes = { name: "biology notes.txt", mimeType: "text/plain", buffer: Buffer.from(NOTES) };

test("a file goes with a message, and is found again by what is in it", async ({ page, user }) => {
  await page.goto("/chat");
  await page.locator('input[type="file"]').setInputFiles(notes);
  const along = page.getByRole("list", { name: "Goes with your message" });
  await expect(along).toContainText("biology notes.txt");
  await page.reload();
  await expect(along).toContainText("biology notes.txt"); // still there
  await page.getByRole("button", { name: "Send" }).click();
  await expect(along).toBeHidden();
  const log = page.getByRole("log");
  await expect(log.getByText("Have a look at biology notes.txt")).toBeVisible();
  await log.getByRole("button", { name: "biology notes.txt" }).click();
  const file = page.getByRole("dialog");
  await expect(file.getByRole("region", { name: "What is in it" })).toContainText("chloroplast");
  await file.getByRole("button", { name: "Close" }).click();

  await runJobs(user, "file.read");
  await page.goto("/files");
  await page.getByLabel("Search your files").fill("chloroplast");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /biology notes/ }).click();
  await file.getByLabel("Name").fill("Chapter seven");
  await file.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: /Chapter seven\.txt/ })).toBeVisible();

  await page.getByRole("button", { name: /Chapter seven/ }).click();
  const saved = page.waitForEvent("download");
  await file.getByRole("button", { name: "Download" }).click();
  expect((await saved).suggestedFilename()).toBe("Chapter seven.txt");
  await file.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Nothing about that")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /Chapter seven/ })).toBeVisible();
});

test("what can't be taken is said", async ({ page, user }) => {
  void user;
  await page.goto("/files");
  await page.locator('input[type="file"]').setInputFiles([
    { ...notes, name: "huge.txt", buffer: Buffer.alloc(4_000_001, "a") },
    { ...notes, name: "program.exe", buffer: Buffer.from("MZ\u0000\u0001") },
  ]);
  await expect(page.getByText(/huge.txt: It's larger than the 4 MB/)).toBeVisible();
  await expect(page.getByText(/program.exe:/)).toBeVisible();
  expect(await user.calls.files()).toEqual([]);
});

test("she sees the screen only while it is shown, one look with each message", async ({
  page,
  user,
}) => {
  void user;
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 200 });
      const draw = canvas.getContext("2d")!;
      setInterval(() => {
        draw.fillStyle = `hsl(${Date.now() % 360} 50% 50%)`;
        draw.fillRect(0, 0, 320, 200);
      }, 50);
      return canvas.captureStream(10);
    };
  });
  await page.goto("/chat");
  await page.getByRole("button", { name: "Add a file, or show me something" }).click();
  await page.getByRole("button", { name: /Show my screen/ }).click();
  await expect(page.getByText("I can see your screen")).toBeVisible();
  const box = page.getByLabel("Message to ALITA");
  await box.fill("What is wrong here?");
  await page.keyboard.press("Enter");
  const log = page.getByRole("log");
  await expect(log.getByRole("button", { name: "Your screen.jpg" })).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByText("I can see your screen")).toBeHidden();
  await box.fill("And now?");
  await page.keyboard.press("Enter");
  await expect(log.getByText("And now?")).toBeVisible();
  await expect(log.getByRole("button", { name: "Your screen.jpg" })).toHaveCount(1);
  // A look isn't a file of theirs.
  await page.goto("/files");
  await expect(page.getByText(/Add a PDF, a document/)).toBeVisible();
});

test("what she may use is theirs to say", async ({ page, user }) => {
  await page.goto("/settings?tab=connections");
  await page.getByText("Your plan", { exact: true }).click();
  const tasks = page.getByRole("combobox", { name: "Puts a task on your list" });
  await tasks.selectOption("never");
  await expect
    .poll(async () => (await user.calls.tools()).find((t) => t.name === "alita.add_task")?.level)
    .toBe("never");
  await page.getByText("Gmail, not connected").click();
  await expect(page.getByText(/I prepare it, and you send it/)).toBeVisible();
  await page.route(`${API}/v1/integrations/github`, (route) =>
    route.fulfill({
      status: 422,
      headers: { "access-control-allow-origin": WEB },
      json: { error: { code: "invalid", message: "GitHub doesn't accept that token." } },
    }),
  );
  await page
    .getByLabel("Token")
    .first()
    .fill("github_pat_" + "a".repeat(30));
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("GitHub doesn't accept that token.")).toBeVisible();
});
