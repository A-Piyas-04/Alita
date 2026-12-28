import type { LifeForm } from "./life";
import type { Block, CalendarEvent, Draft, EventIn, MemoryIn, Recovered, TaskIn } from "./types";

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
  | { kind: "life"; type: LifeForm; id?: string }
  | { kind: "memory"; id?: string; draft?: Partial<MemoryIn> };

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
} satisfies Record<string, (id: string) => Open>;
export type LinkName = keyof typeof LINKS;
export const LINK_NAMES = Object.keys(LINKS) as LinkName[];
