import { expect, it } from "vitest";
import type { Waiting } from "./outbox";
import { thinkingAbout, thinkingWords } from "./thinking";
import type { Message } from "./types";

const waiting = (change: Partial<Waiting>): Waiting => ({
  id: "w1",
  thread: "main",
  conversation: null,
  fresh: null,
  text: "hello",
  voice: false,
  harder: false,
  agent: null,
  at: "2026-12-28T06:00:00Z",
  state: "sending",
  ...change,
});
const message = (status: Message["status"]) =>
  ({
    id: "m1",
    client_message_id: "c1",
    created_at: "2026-12-28T06:05:00Z",
    status,
  }) as Message;

it("counts from the moment a message went out, not from when it was written", () => {
  const box = [waiting({ since: "2026-12-28T09:00:00Z", harder: true })];
  expect(thinkingAbout(box, message("processing"))).toEqual({
    id: "w1",
    since: "2026-12-28T09:00:00Z",
    harder: true,
  });
});

it("knows about an answer that was asked for before a reload or on another device", () => {
  expect(thinkingAbout([], message("processing"))).toMatchObject({ id: "c1", harder: false });
});

it("isn't thinking about messages that haven't left or are answered", () => {
  expect(thinkingAbout([waiting({ state: "waiting" })], message("complete"))).toBeNull();
  expect(thinkingAbout([waiting({ state: "refused" })])).toBeNull();
});

it("says so when it takes longer than usual", () => {
  expect(thinkingWords(false, 2)).toEqual({ doing: "Thinking" });
  expect(thinkingWords(false, 15).more).toMatch(/longer than usual/);
  expect(thinkingWords(true, 2).more).toMatch(/up to a minute/);
  expect(thinkingWords(true, 50).doing).toBe("Still working on it");
});
