import { ago, monthName } from "./time";
import type { Habit, Life } from "./types";

/** What each thing in the Life Hub asks for. Both apps draw their forms from this. */
export type LifeForm =
  | "areas"
  | "responsibilities"
  | "goals"
  | "projects"
  | "people"
  | "habits"
  | "decisions"
  | "rhythms";
export type LifeValues = Record<string, unknown>;
export type LifeShape =
  | {
      as: "text" | "long" | "date" | "time" | "email" | "tel";
      key: string;
      label: string;
      hint?: string;
    }
  | { as: "pick"; key: string; label: string; options: readonly (readonly [string, string])[] }
  | {
      as: "number";
      key: string;
      label: string;
      min: number;
      max: number;
      hint?: string;
      per?: number;
    }
  | { as: "switch"; key: string; label: string; hint?: string }
  | { as: "role"; key: string; label: string; hint: string; when: (form: LifeValues) => boolean }
  | { as: "area" | "days" | "length" | "goal"; key: string };

export interface LifeFormOf {
  one: string;
  name: "title" | "name";
  ask: string;
  start: LifeValues;
  fields: readonly LifeShape[];
  archive: string;
  /** What to say once it's gone. Most things are only archived. */
  gone?: string;
}

const AREA: LifeShape = { as: "area", key: "area_id" };
const NOTES: LifeShape = { as: "long", key: "notes", label: "Notes" };

export const LIFE_FORMS: Record<Exclude<LifeForm, "decisions">, LifeFormOf> = {
  areas: {
    one: "area",
    name: "name",
    ask: "What's this part of your life called?",
    start: { is_protected: false },
    archive: "Archive this area",
    fields: [
      {
        as: "switch",
        key: "is_protected",
        label: "Protect this time",
        hint: "Work never gets planned over what's in here.",
      },
      {
        as: "number",
        key: "weekly_target_minutes",
        label: "Hours a week you'd like for it",
        min: 0,
        max: 100,
        per: 60,
      },
    ],
  },
  responsibilities: {
    one: "role",
    name: "title",
    ask: "What's the role?",
    start: { status: "active" },
    archive: "End this chapter",
    fields: [
      AREA,
      { as: "date", key: "started_on", label: "Since when?" },
      { as: "date", key: "ended_on", label: "Until when?" },
      {
        as: "pick",
        key: "status",
        label: "Right now it's",
        options: [
          ["active", "Active"],
          ["paused", "Paused"],
          ["archived", "Over"],
        ],
      },
      NOTES,
    ],
  },
  goals: {
    one: "goal",
    name: "title",
    ask: "What do you want to reach?",
    start: { horizon: "medium", status: "active", progress: 0 },
    archive: "Drop this goal",
    fields: [
      { as: "long", key: "why", label: "Why does it matter to you?" },
      AREA,
      { as: "date", key: "target_date", label: "By when?" },
      {
        as: "pick",
        key: "horizon",
        label: "How far away is it?",
        options: [
          ["short", "Weeks"],
          ["medium", "Months"],
          ["long", "Years"],
        ],
      },
      { as: "number", key: "progress", label: "How far along, in percent?", min: 0, max: 100 },
      {
        as: "pick",
        key: "status",
        label: "Right now it's",
        options: [
          ["active", "Active"],
          ["paused", "Paused"],
          ["achieved", "Reached"],
          ["dropped", "Dropped"],
        ],
      },
    ],
  },
  projects: {
    one: "project",
    name: "title",
    ask: "What's the project?",
    start: { status: "active" },
    archive: "Drop this project",
    fields: [
      AREA,
      { as: "goal", key: "goal_id" },
      { as: "date", key: "target_date", label: "By when?" },
      {
        as: "pick",
        key: "status",
        label: "Right now it's",
        options: [
          ["active", "Active"],
          ["paused", "Paused"],
          ["done", "Finished"],
          ["dropped", "Dropped"],
        ],
      },
      NOTES,
    ],
  },
  people: {
    one: "person",
    name: "name",
    ask: "What's their name?",
    start: { contact: {} },
    archive: "Remove from my people",
    fields: [
      { as: "text", key: "relation", label: "Who are they to you?" },
      AREA,
      {
        as: "number",
        key: "desired_contact_days",
        label: "Stay in touch every how many days?",
        min: 1,
        max: 3650,
        hint: "Leave it empty and I won't remind you.",
      },
      { as: "tel", key: "contact.phone", label: "Phone", hint: "With the country code." },
      { as: "tel", key: "contact.whatsapp", label: "WhatsApp, if it's a different number" },
      { as: "email", key: "contact.email", label: "Email" },
      NOTES,
    ],
  },
  habits: {
    one: "habit",
    name: "title",
    ask: "What do you want to do regularly?",
    start: { days: [1, 2, 3, 4, 5, 6, 7], duration_minutes: 30, active: true },
    archive: "Stop this habit",
    fields: [
      { as: "days", key: "days" },
      { as: "time", key: "preferred_time", label: "Best time for it", hint: "Optional." },
      { as: "length", key: "duration_minutes" },
      AREA,
      { as: "switch", key: "active", label: "Keep a place for it in my week" },
    ],
  },
  rhythms: {
    one: "time in my week",
    name: "title",
    ask: "What do you call this time?",
    start: { takes: "own", days: [1, 2, 3, 4, 5], starts: "09:00", ends: "17:00" },
    archive: "Take it out of my week",
    gone: "It's out of your week.",
    fields: [
      {
        as: "pick",
        key: "takes",
        label: "What may I plan in it?",
        options: [
          ["own", "Only work for one job or role"],
          ["any", "Anything I need to do"],
          ["none", "Nothing. This time stays free"],
        ],
      },
      {
        as: "role",
        key: "role",
        label: "Which job or role?",
        hint: "A new name adds a new role.",
        when: (form) => form.takes === "own",
      },
      { as: "days", key: "days" },
      { as: "time", key: "starts", label: "From" },
      { as: "time", key: "ends", label: "Until", hint: "Past midnight is fine." },
    ],
  },
};

export const readValue = (values: LifeValues, key: string): unknown => {
  const [head, tail] = key.split(".") as [string, string?];
  return tail ? ((values[head] ?? {}) as LifeValues)[tail] : values[head];
};
export const writeValue = (values: LifeValues, key: string, value: unknown): LifeValues => {
  const [head, tail] = key.split(".") as [string, string?];
  if (!tail) return { ...values, [head]: value };
  const inner = { ...((values[head] ?? {}) as LifeValues) };
  if (value) inner[tail] = value;
  else delete inner[tail];
  return { ...values, [head]: inner };
};

/** In the order they're offered. */
export const LIFE_TYPES: { type: LifeForm; label: string; hint: string }[] = [
  { type: "responsibilities", label: "Role", hint: "Student, intern, older sibling" },
  { type: "goals", label: "Goal", hint: "Something you want to reach" },
  { type: "projects", label: "Project", hint: "Work with an end" },
  { type: "people", label: "Person", hint: "Someone who matters" },
  { type: "habits", label: "Habit", hint: "Something you do regularly" },
  { type: "rhythms", label: "Time in your week", hint: "A job's hours, free evenings" },
  { type: "decisions", label: "Decision", hint: "A question you're weighing" },
  { type: "areas", label: "Area", hint: "A part of your life" },
];

const LIVE = new Set(["active", "paused"]);

export interface LifeGroup {
  label: string;
  type: LifeForm;
  rows: { id: string; name: string; note: string | null; habit?: Habit }[];
}

/** Everything in one area, or everything in none. */
export function inArea(life: Life, area: string | null, known?: Set<string>): LifeGroup[] {
  const here = (x: { area_id?: string | null }) =>
    area ? x.area_id === area : !x.area_id || !known?.has(x.area_id);
  const paused = (s: string) => (s === "paused" ? "Paused" : null);
  return [
    {
      label: "Roles",
      type: "responsibilities",
      rows: life.responsibilities
        .filter((r) => here(r) && LIVE.has(r.status))
        .map((r) => ({ id: r.id, name: r.title, note: paused(r.status) ?? r.notes ?? null })),
    },
    {
      label: "Goals",
      type: "goals",
      rows: life.goals
        .filter((g) => here(g) && LIVE.has(g.status))
        .map((g) => ({
          id: g.id,
          name: g.title,
          note:
            [
              paused(g.status),
              g.progress > 0 && `${g.progress}% there`,
              g.target_date && `by ${shortDate(g.target_date)}`,
            ]
              .filter(Boolean)
              .join(", ") ||
            (g.why ?? null),
        })),
    },
    {
      label: "Projects",
      type: "projects",
      rows: life.projects
        .filter((p) => here(p) && LIVE.has(p.status))
        .map((p) => ({
          id: p.id,
          name: p.title,
          note:
            paused(p.status) ??
            (p.target_date ? `By ${shortDate(p.target_date)}` : (p.notes ?? null)),
        })),
    },
    {
      label: "People",
      type: "people",
      rows: life.people
        .filter((p) => here(p) && !p.archived_at)
        .map((p) => ({
          id: p.id,
          name: p.name,
          note:
            [p.relation, p.last_contact_at && `last talked ${ago(p.last_contact_at)}`]
              .filter(Boolean)
              .join(", ") || null,
        })),
    },
    {
      label: "Habits",
      type: "habits",
      rows: life.habits
        .filter((h) => here(h) && h.active)
        .map((h) => ({ id: h.id, name: h.title, note: null, habit: h })),
    },
  ];
}

const shortDate = (day: string) => `${Number(day.slice(8))} ${monthName(day)}`;

/** One thing as its form shows it: a time in the week carries the name of its job. */
export function lifeRow(
  life: Life,
  type: Exclude<LifeForm, "decisions">,
  id?: string,
): LifeValues | undefined {
  const row = (life[type] as { id: string }[]).find((x) => x.id === id) as LifeValues | undefined;
  if (!row || type !== "rhythms") return row;
  const role = life.responsibilities.find((r) => r.id === row.responsibility_id)?.title ?? null;
  return { ...row, role };
}

/** What was filled in, ready to send. */
export const lifeStart = (type: Exclude<LifeForm, "decisions">, row?: LifeValues): LifeValues => {
  const kind = LIFE_FORMS[type];
  const keys = [kind.name, ...new Set(kind.fields.map((f) => f.key.split(".")[0]!))];
  return Object.fromEntries(keys.map((k) => [k, row?.[k] ?? kind.start[k] ?? null]));
};

const ONE: Record<LifeForm, string> = {
  areas: "area",
  responsibilities: "role",
  goals: "goal",
  projects: "project",
  people: "person",
  habits: "habit",
  decisions: "decision",
  rhythms: "time",
};
/** "2 projects, 1 goal": enough to know whether to open it. */
export const insideOf = (groups: readonly LifeGroup[]) =>
  groups
    .map((g) => `${g.rows.length} ${g.rows.length === 1 ? ONE[g.type] : g.label.toLowerCase()}`)
    .join(", ");

/** The Life Hub in the order it's used: what is for every day, what has something in it, the rest. */
export function lifeNow(life: Life) {
  const areas = life.areas.filter((a) => !a.archived_at);
  const known = new Set(areas.map((a) => a.id));
  const all = [
    ...areas.map((area) => ({
      area: area as Life["areas"][number] | null,
      all: inArea(life, area.id),
    })),
    { area: null, all: inArea(life, null, known) },
  ];
  const parts = all.map(({ area, all: groups }) => ({
    id: area?.id ?? "rest",
    area,
    name: area?.name ?? "Not in an area yet",
    groups: groups.filter((g) => g.type !== "habits" && g.rows.length > 0),
  }));
  return {
    habits: all.flatMap((p) => p.all.filter((g) => g.type === "habits").flatMap((g) => g.rows)),
    full: parts.filter((p) => p.groups.length > 0),
    empty: areas.filter((a) => !parts.find((p) => p.id === a.id)?.groups.length),
  };
}
