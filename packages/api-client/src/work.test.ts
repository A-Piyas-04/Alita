import { expect, it } from "vitest";
import type { Conversation, Work, WorkRun, WorkStep } from "./types";
import {
  costWords,
  emptyWork,
  isUnderWay,
  runWords,
  skillText,
  whereItWent,
  workFrom,
  workWords,
} from "./work";

const TZ = "Asia/Dhaka";
const step = (n: number, status: WorkStep["status"]) =>
  ({ id: `s${n}`, n, title: `Part ${n}`, status }) as WorkStep;
const run = (change: Partial<WorkRun>) =>
  ({
    status: "running",
    note: null,
    steps: [step(1, "done"), step(2, "running"), step(3, "waiting")],
    ...change,
  }) as WorkRun;
const work = (change: Partial<Work>) =>
  ({ status: "active", repeats: "once", next_run_at: null, recent: [], ...change }) as Work;

it("says which step it is at, and why it waits", () => {
  expect(runWords(run({}), TZ)).toBe("Step 2 of 3: Part 2");
  const between = [step(1, "done"), step(2, "failed"), step(3, "waiting")];
  expect(runWords(run({ steps: between }), TZ)).toBe("Step 3 of 3");
  expect(runWords(run({ steps: [step(1, "done")] }), TZ)).toBe("Step 1 of 1");
  expect(runWords(run({ status: "waiting", note: "Waiting for your OK" }), TZ)).toBe(
    "Waiting for your OK",
  );
});

it("a run under way counts for more than what comes next", () => {
  const next = { repeats: "schedule", next_run_at: "2027-01-11T02:00:00Z" } as const;
  expect(workWords(work({ ...next, recent: [run({})] }), TZ)).toBe("Step 2 of 3: Part 2");
  const over = run({ status: "done", finished_at: "2027-01-04T02:00:00Z" });
  expect(workWords(work({ ...next, recent: [over] }), TZ)).toMatch(/^Next /);
  expect(workWords(work({ ...next, status: "paused", recent: [over] }), TZ)).toBe("Paused");
  expect(workWords(work({ repeats: "event" }), TZ)).toBe("Waiting for it to happen");
  expect(workWords(work({ next_run_at: "2027-01-11T02:00:00Z" }), TZ)).toBe("Starting in a moment");
  expect(isUnderWay(over)).toBe(false);
  expect(isUnderWay(undefined)).toBe(false);
});

it("sends only what belongs to the chosen occasion", () => {
  const form = { ...emptyWork({ title: " News " }), goal: "Look it up", days: [1, 4] };
  const base = { title: "News", goal: "Look it up", skill: null, output: "message" };
  expect(workFrom(form)).toEqual(base);
  expect(workFrom({ ...form, rhythm: "week" })).toEqual({
    ...base,
    every: "week",
    at: "08:00",
    days: [1, 4],
  });
  expect(workFrom({ ...form, rhythm: "month", month_day: 31 })).toEqual({
    ...base,
    every: "month",
    at: "08:00",
    month_day: 31,
  });
  expect(workFrom({ ...form, rhythm: "hook" })).toEqual({ ...base, event: "hook" });
});

it("writes a skill as a file, and what thinking took in words", () => {
  const skill = { name: "A", what: "B", tools: [], output: "md", instructions: "1. C" } as const;
  expect(skillText({ ...skill, tools: [] })).toBe(
    "---\nname: A\ndescription: B\noutput: md\n---\n1. C",
  );
  expect(costWords(1, 400, 99)).toBe("1 AI request, 499 tokens");
  expect(costWords(3, 8000, 600)).toBe("3 AI requests, 9k tokens");
});

it("shows where the thinking went, the largest first, and leaves out what used nothing", () => {
  const talk = (id: string, tokens_in: number, title: string | null = null) =>
    ({ id, title, ai_calls: 2, tokens_in, tokens_out: 0 }) as Conversation;
  const run = { id: "r", calls: 5, tokens_in: 4000, tokens_out: 1000 } as WorkRun;
  const work = { title: "News", recent: [run] } as unknown as Work;
  expect(
    whereItWent([talk("a", 900), talk("b", 0), talk("c", 9000, "Trip")], [work]),
  ).toMatchObject([
    { name: "Trip", words: "2 AI requests, 9k tokens" },
    { name: "News, latest run", words: "5 AI requests, 5k tokens" },
    { name: "Conversation", words: "2 AI requests, 900 tokens" },
  ]);
});
