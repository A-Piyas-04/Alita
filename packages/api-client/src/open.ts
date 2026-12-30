import type { LifeForm } from "./life";
import type { Screen } from "./live/commands";
import type {
  Block,
  CalendarEvent,
  Draft,
  EventIn,
  MemoryIn,
  OwnReminder,
  Recovered,
  TaskIn,
  Where,
  WorkIn,
} from "./types";

/** Everything that opens on top of a screen. One at a time, so there is always one way back. */
export type Open =
  | { kind: "task"; id?: string; draft?: Partial<TaskIn> }
  | { kind: "event"; id?: string; event?: CalendarEvent; draft?: Partial<EventIn> }
  | { kind: "block"; block: Block }
  | { kind: "approval"; id: string }
  | { kind: "send"; draft: Draft }
  | {
      kind: "plan";
      proposal: NonNullable<Recovered["proposal"]>;
      message?: string;
      approval?: string | null;
    }
  | { kind: "promise"; id?: string }
  | { kind: "reminder"; id?: string; reminder?: OwnReminder }
  | { kind: "life"; type: LifeForm; id?: string }
  | { kind: "memory"; id?: string; draft?: Partial<MemoryIn> }
  | { kind: "file"; id: string }
  | { kind: "work"; id?: string; draft?: Partial<WorkIn> };

/** What `?task=…` and its siblings open. The server writes these links, both apps follow them. */
export const LINKS = {
  task: (id) => ({ kind: "task", id }),
  event: (id) => ({ kind: "event", id }),
  promise: (id) => ({ kind: "promise", id }),
  goal: (id) => ({ kind: "life", type: "goals", id }),
  person: (id) => ({ kind: "life", type: "people", id }),
  area: (id) => ({ kind: "life", type: "areas", id }),
  decision: (id) => ({ kind: "life", type: "decisions", id }),
  rhythm: (id) => ({ kind: "life", type: "rhythms", id }),
  memory: (id) => ({ kind: "memory", id }),
  approval: (id) => ({ kind: "approval", id }),
  reminder: (id) => ({ kind: "reminder", id }),
  file: (id) => ({ kind: "file", id }),
  work: (id) => ({ kind: "work", id }),
} satisfies Record<string, (id: string) => Open>;
export type LinkName = keyof typeof LINKS;
export const LINK_NAMES = Object.keys(LINKS) as LinkName[];

/** Where each screen lives. The same in both apps. */
const ADDRESS: Record<Screen, string> = {
  today: "/today",
  chat: "/chat",
  planner: "/planner",
  tasks: "/planner?tab=tasks",
  life: "/life",
  memory: "/memory",
  files: "/files",
  work: "/work",
  approvals: "/activity?tab=approvals",
  activity: "/activity",
  settings: "/settings",
};
export const addressOf = (screen: Screen, day?: string | null) =>
  screen === "planner" && day ? `/planner?day=${day}` : ADDRESS[screen];

/** The screen at an address. The longest match wins, so tasks aren't mistaken for the planner. */
export function screenAt(path: string, tab: string | null | undefined): Screen | null {
  const all = Object.entries(ADDRESS) as [Screen, string][];
  const exact = all.find(([, a]) => tab && a === `${path}?tab=${tab}`);
  return (exact ?? all.find(([, a]) => path === a || path.startsWith(`${a}/`)))?.[0] ?? null;
}

type Thing = NonNullable<Where["entity_type"]>;
const THINGS: Record<Exclude<Thing, "block">, (id: string) => Open> = {
  task: LINKS.task,
  event: LINKS.event,
  commitment: LINKS.promise,
  goal: LINKS.goal,
  project: (id) => ({ kind: "life", type: "projects", id }),
  person: LINKS.person,
  reminder: LINKS.reminder,
  file: LINKS.file,
  work: LINKS.work,
};
/** What to open for something she names. Planned time has nothing of its own to open. */
export const openingOf = (type: Thing, id: string): Open | null =>
  type === "block" ? null : THINGS[type](id);

/** What is open, in the words the server uses. */
export function thingOpen(open: Open | null): Pick<Where, "entity_type" | "entity_id"> {
  const as = (entity_type: Thing, entity_id: string | undefined) =>
    entity_id ? { entity_type, entity_id } : {};
  switch (open?.kind) {
    case "task":
      return as("task", open.id);
    case "event":
      return as("event", open.id ?? open.event?.id);
    case "block":
      return as("block", open.block.id);
    case "promise":
      return as("commitment", open.id);
    case "reminder":
      return as("reminder", open.id ?? open.reminder?.id);
    case "file":
      return as("file", open.id);
    case "work":
      return as("work", open.id);
    case "life": {
      const type = ({ goals: "goal", projects: "project", people: "person" } as const)[
        open.type as "goals"
      ];
      return type ? as(type, open.id) : {};
    }
    default:
      return {};
  }
}
