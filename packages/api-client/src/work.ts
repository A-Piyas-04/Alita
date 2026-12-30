import { midSentence, when } from "./time";
import type { Conversation, Skill, Work, WorkIn, WorkRun, WorkStep } from "./types";

const ALIVE = ["planning", "running", "waiting", "checking"];
export const isUnderWay = (run: Pick<WorkRun, "status"> | undefined): boolean =>
  run !== undefined && ALIVE.includes(run.status);
/** Still hers to do, or resting until the next time. */
export const goesOn = (w: Pick<Work, "status">) => w.status === "active" || w.status === "paused";

/** One line on where a run stands. The server's own note wins: it knows why it waits. */
export function runWords(run: WorkRun, tz: string): string {
  const over = run.steps.filter((s) => ["done", "failed", "skipped"].includes(s.status)).length;
  switch (run.status) {
    case "planning":
      return run.note ?? "Working out how to do it";
    case "running": {
      const now = run.steps.find((s) => s.status === "running");
      const step = Math.min(over + 1, run.steps.length);
      return `Step ${step} of ${run.steps.length}${now ? `: ${now.title}` : ""}`;
    }
    case "waiting":
      return run.note ?? "Waiting";
    case "checking":
      return "Checking what came out";
    case "cancelled":
      return "Stopped before it was done";
    default:
      return `${ENDED[run.status]} ${midSentence(when(run.finished_at ?? run.started_at, tz))}`;
  }
}
const ENDED: Record<string, string> = {
  done: "Done",
  partly: "Done in part",
  failed: "Didn't work out",
};

/** What the list says below the title. */
export function workWords(w: Work, tz: string): string {
  const last = w.recent[0];
  if (last && isUnderWay(last)) return runWords(last, tz);
  if (w.status === "paused") return "Paused";
  if (w.status === "cancelled") return "Stopped";
  if (w.status === "active" && w.repeats === "once") return "Starting in a moment";
  if (w.status === "active" && w.next_run_at) return `Next ${midSentence(when(w.next_run_at, tz))}`;
  if (w.status === "active" && w.repeats === "event") return "Waiting for it to happen";
  return last ? runWords(last, tz) : "Not started";
}

export const STEP_STATE: Record<WorkStep["status"], string> = {
  waiting: "Still to do",
  running: "Doing it now",
  asking: "Needs your OK",
  done: "Done",
  failed: "Didn't work",
  skipped: "Left out",
};
export const OUTPUTS: readonly { value: Work["output"]; label: string }[] = [
  { value: "message", label: "A message" },
  { value: "docx", label: "A Word document" },
  { value: "xlsx", label: "A spreadsheet" },
  { value: "md", label: "A Markdown file" },
];
export const NOTIFY: readonly { value: Work["notify"]; label: string }[] = [
  { value: "always", label: "Every time" },
  { value: "changes", label: "When something is new" },
  { value: "never", label: "Never, I'll look here" },
];
/** When it happens, as one choice. What needs more than that follows below it. */
export const OCCASIONS = [
  { value: "once", label: "Once, now" },
  { value: "day", label: "Every day" },
  { value: "week", label: "Every week" },
  { value: "month", label: "Every month" },
  { value: "calendar", label: "When my calendar changes" },
  { value: "file", label: "When I add a file" },
  { value: "task_done", label: "When I finish a task" },
  { value: "task_missed", label: "When planned work didn't happen" },
  { value: "hook", label: "When another app calls" },
] as const;
export type Occasion = (typeof OCCASIONS)[number]["value"];

export interface WorkForm {
  title: string;
  goal: string;
  rhythm: Occasion;
  at: string;
  days: number[];
  month_day: number;
  skill: string;
  output: Work["output"];
}
export const emptyWork = (draft: Partial<WorkIn> = {}): WorkForm => ({
  title: draft.title ?? "",
  goal: draft.goal ?? "",
  rhythm: draft.every ?? draft.event ?? "once",
  at: draft.at ?? "08:00",
  days: draft.days?.length ? draft.days : [1],
  month_day: draft.month_day ?? 1,
  skill: draft.skill ?? "",
  output: draft.output ?? "message",
});
/** What the server wants to know, from what the form shows. */
export function workFrom(f: WorkForm): WorkIn {
  const base = {
    title: f.title.trim(),
    goal: f.goal.trim(),
    skill: f.skill || null,
    output: f.output,
  };
  switch (f.rhythm) {
    case "once":
      return base;
    case "day":
      return { ...base, every: "day", at: f.at };
    case "week":
      return { ...base, every: "week", at: f.at, days: f.days };
    case "month":
      return { ...base, every: "month", at: f.at, month_day: f.month_day };
    default:
      return { ...base, event: f.rhythm };
  }
}

/** A skill as a SKILL.md, for editing it. */
export const skillText = (s: Pick<Skill, "name" | "what" | "tools" | "output" | "instructions">) =>
  [
    "---",
    `name: ${s.name}`,
    `description: ${s.what}`,
    ...(s.tools.length ? [`tools: ${s.tools.join(", ")}`] : []),
    `output: ${s.output}`,
    "---",
    s.instructions,
  ].join("\n");
export const NEW_SKILL = skillText({
  name: "Lab report",
  what: "Writes up an experiment from my notes",
  tools: ["files.search", "files.read", "files.create"],
  output: "docx",
  instructions:
    "1. Find the notes of the experiment and read them completely.\n2. Write: aim, setup, what was measured, result, what I'd change.\n3. Numbers exactly as they are in the notes.",
});
export const HOOK_HELP =
  "Whoever has this address can start this one piece of work and send up to 32 KB of text along. Keep it like a password. I show it only now.";

/** Thinking costs nothing here, but there is only so much of it each day. */
export function costWords(calls: number, tokensIn: number, tokensOut: number): string {
  const tokens = tokensIn + tokensOut;
  const size = tokens < 1000 ? `${tokens}` : `${Math.round(tokens / 1000)}k`;
  return `${calls} AI ${calls === 1 ? "request" : "requests"}, ${size} tokens`;
}

/** Where the thinking went lately: conversations and work done alone, the largest first. */
export const whereItWent = (talks: Conversation[], works: Work[]) =>
  [
    ...talks.map((c) => ({ ...c, name: c.title ?? "Conversation", calls: c.ai_calls })),
    ...works.flatMap((w) => w.recent.map((r) => ({ ...r, name: `${w.title}, latest run` }))),
  ]
    .map((x) => ({
      id: x.id,
      name: x.name,
      words: costWords(x.calls, x.tokens_in, x.tokens_out),
      weight: x.tokens_in + x.tokens_out,
    }))
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 6);
