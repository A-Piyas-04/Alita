import { expect, it } from "vitest";
import { createStream } from "./stream";

const answer = { conversation_id: "c", ui: [] };
const body = { text: "hi", client_message_id: "1" } as never;
const chunked = (parts: string[]) =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const p of parts) c.enqueue(new TextEncoder().encode(p));
        c.close();
      },
    }),
  );
const stream = (response: Response) =>
  createStream({
    baseUrl: "http://x/",
    getToken: async () => "t",
    fetch: async (url) => {
      expect(url).toBe("http://x/v1/chat/stream");
      return response;
    },
  });

it("tells each step, however the bytes arrive", async () => {
  const steps: string[] = [];
  const text = `data: {"step":{"step":"heard"}}\n\n: still here\n\ndata: {"done":${JSON.stringify(answer)}}\n\n`;
  const out = await stream(chunked([text.slice(0, 9), text.slice(9, 50), text.slice(50)]))(
    body,
    (s) => steps.push(s.step),
  );
  expect(steps).toEqual(["heard"]);
  expect(out).toEqual(answer);
});

it("calls a stream that breaks off a lost connection, so it is sent again", async () => {
  await expect(
    stream(chunked([`data: {"step":{"step":"heard"}}\n\n`]))(body, () => {}),
  ).rejects.toMatchObject({ code: "offline" });
});

it("passes on the server's own words", async () => {
  const refused = new Response(
    JSON.stringify({ error: { code: "rate_limited", message: "Slow." } }),
    {
      status: 429,
    },
  );
  await expect(stream(refused)(body, () => {})).rejects.toMatchObject({ message: "Slow." });
});
