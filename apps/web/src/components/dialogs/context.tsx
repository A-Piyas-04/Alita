"use client";

import type {
  Block,
  CalendarEvent,
  Draft,
  EventIn,
  MemoryIn,
  Recovered,
  TaskIn,
} from "@alita/api-client";
import { createContext, use } from "react";

export type LifeForm =
  "areas" | "responsibilities" | "goals" | "projects" | "people" | "habits" | "decisions";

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

export const DialogContext = createContext<(open: Open | null) => void>(() => undefined);
export const useDialog = () => use(DialogContext);
