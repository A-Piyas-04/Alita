import type { Block, CalendarEvent, Planner } from "./types";
import { addDays, clock24, dayKey, fromLocal, localParts } from "./time";

export const DAY = 24 * 60;
export const SNAP = 15;

export type Item =
  | { kind: "event"; id: string; title: string; from: string; to: string; event: CalendarEvent }
  | { kind: "block"; id: string; title: string; from: string; to: string; block: Block };

/** A piece of an item inside one day, in minutes from midnight, with its place among overlaps. */
export interface Placed {
  item: Item;
  top: number;
  end: number;
  column: number;
  columns: number;
}

const minutesOf = (value: string, tz: string) => {
  const p = localParts(value, tz);
  return p.hour * 60 + p.minute;
};

export const itemsOf = (plan: Pick<Planner, "events" | "blocks">): Item[] => [
  ...plan.events
    .filter((e) => !e.all_day)
    .map((event): Item => ({
      kind: "event",
      id: event.id,
      title: event.title,
      from: event.starts_at,
      to: event.ends_at,
      event,
    })),
  ...plan.blocks.map((block): Item => ({
    kind: "block",
    id: block.id,
    title: block.title,
    from: block.starts_at,
    to: block.ends_at,
    block,
  })),
];

/** What part of a stretch of time falls inside a day. Null when none does. */
export function within(day: string, from: string, to: string, tz: string) {
  const [first, last] = [dayKey(from, tz), dayKey(to, tz)];
  if (day < first || day > last) return null;
  const top = first === day ? minutesOf(from, tz) : 0;
  const end = last === day ? minutesOf(to, tz) : DAY;
  return end > top ? { top, end } : null;
}

/** Overlapping things share the width. Things that only touch don't. */
export function layoutDay(items: readonly Item[], day: string, tz: string): Placed[] {
  const inside = items
    .flatMap((item) => {
      const part = within(day, item.from, item.to, tz);
      return part ? [{ item, ...part, column: 0, columns: 1 }] : [];
    })
    .sort((a, b) => a.top - b.top || b.end - a.end || a.item.id.localeCompare(b.item.id));
  let group: Placed[] = [];
  let groupEnd = -1;
  const close = () => {
    const columns = Math.max(0, ...group.map((p) => p.column)) + 1;
    for (const p of group) p.columns = columns;
    group = [];
  };
  for (const p of inside) {
    if (p.top >= groupEnd) close();
    const taken = new Set(group.filter((g) => g.end > p.top).map((g) => g.column));
    while (taken.has(p.column)) p.column += 1;
    group.push(p);
    groupEnd = Math.max(groupEnd, p.end);
  }
  close();
  return inside;
}

export const snap = (minutes: number, length = SNAP) =>
  Math.max(0, Math.min(DAY - length, Math.round(minutes / SNAP) * SNAP));

export const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export const span = (first: string, days: number) =>
  Array.from({ length: days }, (_, i) => addDays(first, i));

export const isReadOnly = (event: Pick<CalendarEvent, "source" | "read_only">) =>
  event.source === "ics" || event.read_only;

/** The user can't move what lives in someone else's calendar. */
export const canMove = (item: Item) =>
  item.kind === "event" ? !isReadOnly(item.event) : item.block.status === "planned";

/** Where a new event starts out: the day that is on the screen, at an hour that isn't over. */
export function newEventAt(day: string, tz: string, now = new Date()): string {
  const today = dayKey(now, tz) === day;
  const hour = Number(clock24(now, tz).slice(0, 2)) + 1;
  return fromLocal(day, today && hour > 10 ? `${Math.min(hour, 23)}:00` : "10:00", tz);
}

export const allDay = (events: readonly CalendarEvent[], day: string, tz: string) =>
  events.filter((e) => e.all_day && within(day, e.starts_at, e.ends_at, tz));
