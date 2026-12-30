import { type Page, test as base, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { addDays, createApi, createCalls, fromLocal, todayKey } from "@alita/api-client";
import { API, KEY, SECRET, SUPABASE, TZ } from "./env";

export { TZ };
export const today = () => todayKey(new Date(), TZ);
export const at = (days: number, clock: string) => fromLocal(addDays(today(), days), clock, TZ);

export interface User {
  id: string;
  email: string;
  session: Record<string, unknown>;
  calls: ReturnType<typeof createCalls>;
}

export async function newUser(onboarded = true): Promise<User> {
  const email = `e2e-${randomUUID()}@example.com`;
  const answer = await fetch(`${SUPABASE}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: "correct horse battery",
      data: { display_name: "Sam" },
    }),
  });
  if (!answer.ok)
    throw new Error(`Couldn't sign up: ${answer.status}. Is \`pnpm db:start\` running?`);
  const session = (await answer.json()) as { access_token: string; user: { id: string } };
  const calls = createCalls(
    createApi({ baseUrl: API, getToken: async () => session.access_token }),
  );
  if (onboarded)
    await calls.updateMe({
      privacy_acknowledged: true,
      onboarded: true,
      timezone: TZ,
      // Night owls run tests too: any hour has room to plan in.
      work_start: "06:00",
      work_end: "23:30",
      work_on_weekends: true,
      // Still to come, or the next brief would be tomorrow's.
      briefing_time: "23:59",
      quiet_start: "00:00",
      quiet_end: "00:01",
    });
  return { id: session.user.id, email, session, calls };
}

export async function enter(page: Page, user: User) {
  await page.addInitScript(
    ([value]) => localStorage.setItem("sb-127-auth-token", value!),
    [JSON.stringify(user.session)],
  );
}

/** Straight into the local test database, for what no client may do. */
export function database(sql: string) {
  const done = spawnSync(
    "docker",
    ["exec", "-i", "supabase_db_alita", "psql", "-U", "postgres", "-qtA", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8" },
  );
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout;
}

/** Makes this user's waiting background jobs due, and lets the worker do them. */
export async function runJobs(user: User, kind = "%") {
  database(
    `update jobs set run_at = now() where user_id = '${user.id}' and status = 'queued' and type like '${kind}'`,
  );
  const run = await fetch(`${API}/internal/worker/run`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  if (!run.ok) throw new Error(`Worker said ${run.status}`);
}

/** A believable week for one person. */
export async function fill({ calls }: User) {
  const life = await calls.life();
  const area = (name: RegExp) => life.areas.find((a) => name.test(a.name))?.id ?? null;
  const work = area(/profession/i);
  const study = area(/educat/i);
  await calls.createLife("responsibilities", {
    title: "Computer science student",
    area_id: study,
    started_on: "2023-01-10",
  });
  await calls.createLife("responsibilities", {
    title: "Software intern",
    area_id: work,
    notes: "Backend team, until March",
  });
  await calls.createLife("responsibilities", {
    title: "Teaching assistant",
    area_id: study,
    started_on: "2025-01-10",
    ended_on: "2025-12-20",
    status: "archived",
  });
  const goal = (await calls.createLife("goals", {
    title: "Graduate with a thesis I'm proud of",
    area_id: study,
    target_date: addDays(today(), 150),
    progress: 35,
  })) as unknown as { id: string };
  await calls.createLife("projects", { title: "Thesis", area_id: study, goal_id: goal.id });
  await calls.createLife("projects", { title: "Client dashboard", area_id: work });
  const rafi = (await calls.createLife("people", {
    name: "Rafi",
    relation: "Client",
    area_id: work,
    contact: { whatsapp: "+8801700000000" },
  })) as unknown as { id: string };
  await calls.createLife("people", {
    name: "Nadia",
    relation: "Old friend",
    area_id: area(/social/i),
    desired_contact_days: 21,
  });
  await calls.createLife("habits", {
    title: "Read before bed",
    area_id: area(/growth/i),
    preferred_time: "22:45",
    duration_minutes: 30,
  });
  await calls.createLife("decisions", {
    title: "Stay at the internship or freelance full time?",
    options: [
      { name: "Stay", upside: "Steady, good mentors", downside: "Less time for clients" },
      {
        name: "Freelance",
        upside: "More money now",
        downside: "No safety net",
        risk: "Dry months",
      },
    ],
    recommendation: "Stay until graduation, then decide with one more client signed.",
  });
  await calls.createEvent({
    title: "Project demo",
    starts_at: at(1, "10:00"),
    ends_at: at(1, "11:00"),
    person_ids: [rafi.id],
  });
  await calls.createEvent({
    title: "Dinner with family",
    starts_at: at(1, "20:00"),
    ends_at: at(1, "21:30"),
    flexibility: "fixed",
  });
  await calls.createEvent({
    title: "Algorithms lecture",
    starts_at: at(3, "11:00"),
    ends_at: at(3, "12:30"),
  });
  const feature = await calls.createTask({
    title: "Client dashboard filters",
    area_id: work,
    estimate_minutes: 180,
    importance: 5,
    consequence_level: 3,
    due_at: at(2, "18:00"),
    due_kind: "hard",
  });
  await calls.createCommitment({
    title: "Dashboard filters",
    person_id: rafi.id,
    task_id: feature.id,
    promised_due_at: at(2, "18:00"),
  });
  await calls.createCommitment({
    title: "Lend me the oscilloscope",
    counterparty: "Tanvir",
    direction: "they_owe",
    promised_due_at: at(4, "23:59"),
  });
  const tasks = [
    ["Backend integration", 120, 4, at(1, "18:00")],
    ["Thesis chapter two outline", 90, 4, at(5, "23:59")],
    ["Send CV to the lab", 30, 5, at(3, "23:59")],
    ["Call Nadia", 20, 2, null],
    ["Tidy up the side project readme", 45, 1, null],
  ] as const;
  for (const [title, estimate_minutes, importance, due_at] of tasks)
    await calls.createTask({ title, estimate_minutes, importance, due_at });
  const late = await calls.createTask({
    title: "Workshop slides",
    area_id: study,
    estimate_minutes: 60,
    importance: 4,
  });
  await calls.createCommitment({
    title: "Workshop slides",
    counterparty: "Farhan",
    task_id: late.id,
    promised_due_at: at(-1, "18:00"),
  });
  const plan = await calls.replan("week");
  if (plan.id) await calls.applyPlan(plan.id);
  for (const [content, kind, sensitivity] of [
    ["Works best in the evening, after nine.", "preference", "normal"],
    ["Rafi prefers short WhatsApp messages.", "relationship", "normal"],
    ["The internship ends in March.", "fact", "normal"],
    ["Doctor's appointment results are due next month.", "fact", "private"],
  ] as const)
    await calls.createMemory({ content, kind, sensitivity });
  return { rafi: rafi.id, feature: feature.id, late: late.id };
}

/** Two jobs, an evening that stays free, and work whose time has just passed. */
export async function live({ calls }: User) {
  await calls.createLife("rhythms", {
    title: "Internship",
    role: "Software intern",
    takes: "own",
    days: [7, 1, 2, 3, 4],
    starts: "09:00",
    ends: "17:00",
  });
  await calls.createLife("rhythms", {
    title: "Teaching",
    role: "Private tutor",
    takes: "own",
    days: [6],
    starts: "10:00",
    ends: "14:00",
  });
  await calls.createLife("rhythms", {
    title: "Family evening",
    takes: "none",
    days: [5],
    starts: "18:00",
    ends: "23:00",
  });
  await calls.createLife("rhythms", {
    title: "Side project",
    takes: "any",
    days: [1, 3],
    starts: "19:00",
    ends: "22:00",
  });
  const task = await calls.createTask({
    title: "Prepare the tutoring notes",
    estimate_minutes: 60,
  });
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  await calls.createBlock({ task_id: task.id, starts_at: hoursAgo(2), ends_at: hoursAgo(1) });
  return task.id;
}

export const test = base.extend<{ user: User }>({
  page: async ({ page }, give) => {
    // The headless shell has no speech service, and dies when a page asks for one. Browsers don't.
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, { available?: unknown } | undefined>;
      const speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (speech) speech.available = async () => "unavailable";
    });
    await give(page);
  },
  user: async ({ page }, give) => {
    const user = await newUser();
    await enter(page, user);
    await give(user);
  },
});
export { expect };

/** Stands in for the browser's speech engine. `window.hear("...")` is somebody talking. */
export const talks = (page: Page) =>
  page.addInitScript(() => {
    class Engine extends EventTarget {
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      start() {
        (window as unknown as { hear: unknown }).hear = (text: string, isFinal = true) =>
          this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] });
        (window as unknown as { fail: unknown }).fail = (error: string) =>
          this.onerror?.({ error });
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }
    Object.assign(window, { SpeechRecognition: Engine, webkitSpeechRecognition: Engine });
  });
export async function hear(page: Page, text: string, final = true) {
  type Ear = { hear?: (t: string, f: boolean) => void };
  await page.waitForFunction(() => !!(window as unknown as Ear).hear); // the microphone is open
  await page.evaluate(([t, f]) => (window as unknown as Ear).hear!(t, f), [text, final] as const);
}

/** Stands in for the desktop app around the page. */
export const computer = (page: Page) =>
  page.addInitScript(() => {
    const asked: unknown[][] = [];
    const note =
      (what: string) =>
      async (...rest: unknown[]) =>
        void asked.push([what, ...rest]);
    const kept = JSON.parse(localStorage.getItem("fake-computer") ?? "null") as null | {
      apps: string[];
      folders: string[];
      scripts: string[];
    };
    const offers = kept ?? { apps: [], folders: [], scripts: [] };
    const about = async () => {
      localStorage.setItem("fake-computer", JSON.stringify(offers));
      return {
        name: "Desk",
        can: ["computer.open", "computer.find", "device.continue"],
        offers: structuredClone(offers),
        shortcut: "Control+Shift+Space",
        listening: true,
        atLogin: false,
        tellsWindow: false,
      };
    };
    Object.assign(window, {
      asked,
      alitaDesktop: {
        about,
        perform: async (job: unknown) => {
          asked.push(["perform", job]);
          return { ok: true, words: "Opened Thesis" };
        },
        pick: async (kind: keyof typeof offers) => {
          offers[kind].push("Thesis");
          return about();
        },
        drop: async (kind: keyof typeof offers, name: string) => {
          offers[kind] = offers[kind].filter((n) => n !== name);
          return about();
        },
        change: about,
        front: note("front"),
        floating: note("floating"),
        fit: note("fit"),
        onTalk: (listener: (front: null) => void) =>
          Object.assign(window, { shortcut: () => listener(null) }),
        onGo: () => undefined,
      },
    });
  });
