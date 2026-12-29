import { chromium } from "@playwright/test";
import { enter, fill, newUser, test } from "./fixtures";

/**
 * One real conversation, with the real model and a recording for a microphone. Needs an API with a
 * Gemini key on the tests' port: `REAL_VOICE=recording.wav pnpm e2e real-voice`. Prints what
 * happened when, in seconds after the microphone opened.
 */
test("a real conversation, by the clock", async () => {
  const recording = process.env.REAL_VOICE;
  test.skip(!recording, "Only when asked for");
  test.setTimeout(120_000);
  const user = await newUser();
  await fill(user);
  const browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${recording}%noloop`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const page = await browser.newPage({ baseURL: "http://localhost:3100" });
  page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
  page.on("websocket", (ws) => console.log("socket:", ws.url().replace(/=.*/, "=…")));
  await enter(page, user);
  await page.addInitScript(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    let from = 0;
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await ask(c);
      from = performance.now();
      return stream;
    };
    const lines: string[] = [];
    Object.assign(window, { lines });
    let last = "";
    setInterval(() => {
      const card = document.querySelector('section[aria-label="Talking with ALITA"]');
      const now = card
        ? [...card.querySelectorAll("p")]
            .slice(0, 2)
            .map((p) => p.textContent)
            .join(" | ")
        : "closed";
      if (now !== last) lines.push(`${((performance.now() - from) / 1000).toFixed(2)} ${now}`);
      last = now;
    }, 30);
  });
  await page.goto("/today");
  await page.getByRole("button", { name: "Talk to ALITA" }).first().click();
  await page.waitForTimeout(Number(process.env.REAL_FOR ?? 38) * 1000);
  console.log(
    (await page.evaluate(() => (window as unknown as { lines: string[] }).lines)).join("\n"),
  );
  const [chat] = (await user.calls.conversations()).items;
  for (const m of (await user.calls.messages(chat!.id)).items)
    console.log(m.role, m.created_at.slice(14, 23), m.content.slice(0, 200));
  await browser.close();
});
