import { expect, it } from "vitest";
import type { Waiting } from "./outbox";
import { teamNow, thinkingAbout, thinkingWords } from "./thinking";
import type { AgentRun, Message } from "./types";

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

it("shows who is looking at it, and who is back", () => {
  const busy = (...agents: string[]) => agents.map((agent) => ({ agent }) as AgentRun);
  const first = teamNow([], busy("planning", "goal"));
  expect(first.map((s) => [s.name, s.done])).toEqual([
    ["Planning", false],
    ["Goals", false],
  ]);
  expect(teamNow(first, busy("planning", "goal"))).toBe(first);
  expect(thinkingWords(false, 5, first).doing).toBe("Asking my team");
  const half = teamNow(first, busy("goal"));
  expect(half.map((s) => s.done)).toEqual([true, false]);
  const back = teamNow(half, []);
  expect(thinkingWords(false, 9, back).doing).toBe("Weighing what they said");
  expect(thinkingWords(false, 50, back).doing).toBe("Still working on it");
});

it("says so when it takes longer than usual", () => {
  expect(thinkingWords(false, 2)).toEqual({ doing: "Thinking" });
  expect(thinkingWords(false, 15).more).toMatch(/longer than usual/);
  expect(thinkingWords(true, 2).more).toMatch(/up to a minute/);
  expect(thinkingWords(false, 2, [], { step: "using", detail: "Checking GitHub" }).doing).toBe(
    "Checking GitHub",
  );
  expect(thinkingWords(true, 50).doing).toBe("Still working on it");
});
