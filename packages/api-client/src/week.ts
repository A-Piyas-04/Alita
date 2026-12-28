import { DAY } from "./calendar";
import { clock } from "./time";
import type { Life, Profile, Rhythm } from "./types";
import { REPEAT_DAYS } from "./words";

/** What a stretch of an ordinary week is for. Sleep comes from the profile. */
export type Purpose = Rhythm["takes"] | "busy" | "sleep";
export const PURPOSES: Record<Purpose, string> = {
  own: "A job's own hours",
  any: "Open for anything",
  none: "Kept free",
  busy: "Busy, nothing planned",
  sleep: "Asleep",
};

export interface Stretch {
  id: string;
  title: string;
  purpose: Purpose;
  /** Minutes from midnight. */
  from: number;
  to: number;
}
export interface WeekDay {
  value: number;
  label: string;
  stretches: Stretch[];
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const saidTime = (time: string) => clock(`2026-01-01T${time.slice(0, 5)}:00Z`, "UTC");

/** Being in class belongs to a role, though none of its tasks can be done then. */
const purposeOf = (r: Rhythm): Purpose =>
  r.takes === "none" && r.responsibility_id ? "busy" : r.takes;

/** "Sun to Thu", "Mon, Wed and Fri", "Every day". A week has no end, so neither does a run. */
export function daysText(days: readonly number[]): string {
  const on = [...new Set(days)].sort((a, b) => a - b);
  const label = (d: number) => REPEAT_DAYS[d - 1]!.label;
  if (on.length === 7) return "Every day";
  const first = on.find((d) => !on.includes(d === 1 ? 7 : d - 1)) ?? on[0]!;
  const run = on.map((_, i) => ((first - 1 + i) % 7) + 1);
  if (on.length > 2 && run.every((d) => on.includes(d)))
    return `${label(first)} to ${label(run.at(-1)!)}`;
  const names = on.map(label);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
}

/** Seven days, each with what fills it. What goes past midnight continues the next morning. */
export function weekOf(
  rhythms: readonly Rhythm[],
  me: Pick<Profile, "sleep_start" | "sleep_end">,
): WeekDay[] {
  const all = [
    { id: "sleep", title: "Asleep", purpose: "sleep" as Purpose, days: [1, 2, 3, 4, 5, 6, 7] },
    ...rhythms.map((r) => ({
      id: r.id,
      title: r.title,
      purpose: purposeOf(r),
      days: r.days,
    })),
  ].map((r, i) => {
    const [starts, ends] =
      i === 0 ? [me.sleep_start, me.sleep_end] : [rhythms[i - 1]!.starts, rhythms[i - 1]!.ends];
    return { ...r, from: minutes(starts), to: minutes(ends) };
  });
  return REPEAT_DAYS.map(({ value, label }) => {
    const before = value === 1 ? 7 : value - 1;
    const stretches = all.flatMap(({ id, title, purpose, days, from, to }): Stretch[] => {
      const part = (a: number, b: number) =>
        b > a ? [{ id, title, purpose, from: a, to: b }] : [];
      const today = (days as readonly number[]).includes(value);
      if (from < to) return today ? part(from, to) : [];
      const late = (days as readonly number[]).includes(before);
      return [...(late ? part(0, to) : []), ...(today && from !== to ? part(from, DAY) : [])];
    });
    return { value, label, stretches: stretches.sort((a, b) => a.from - b.from) };
  });
}

/** One line of when, one of what for. */
export function rhythmWords(r: Rhythm, life: Pick<Life, "responsibilities">) {
  const role = life.responsibilities.find((x) => x.id === r.responsibility_id)?.title;
  const what: Record<Purpose, string> = {
    own: `Only for ${role ?? "this"}`,
    any: "Open for anything you need to do",
    none: "Kept free. Work is never planned here",
    busy: `Busy with ${role ?? "this"}. Nothing is planned here`,
    sleep: "Asleep",
  };
  return {
    when: `${daysText(r.days)}, ${saidTime(r.starts)} to ${saidTime(r.ends)}`,
    what: what[purposeOf(r)],
  };
}
