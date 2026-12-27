// Every date the user sees is in the time zone of their profile, not of the device.
const cache = new Map<string, Intl.DateTimeFormat>();

function format(tz: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${tz}|${JSON.stringify(options)}`;
  let found = cache.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat("en-US", { ...options, timeZone: tz });
    cache.set(key, found);
  }
  return found;
}

const toDate = (value: string | Date) => (typeof value === "string" ? new Date(value) : value);

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function localParts(value: string | Date, tz: string): LocalParts {
  const out: Record<string, number> = {};
  const parts = format(tz, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(toDate(value));
  for (const p of parts) if (p.type !== "literal") out[p.type] = Number(p.value);
  return {
    year: out.year!,
    month: out.month!,
    day: out.day!,
    hour: out.hour! % 24,
    minute: out.minute!,
  };
}

const two = (n: number) => String(n).padStart(2, "0");

/** 'YYYY-MM-DD' of a moment, in the user's zone. */
export function dayKey(value: string | Date, tz: string): string {
  const p = localParts(value, tz);
  return `${p.year}-${two(p.month)}-${two(p.day)}`;
}

/** The day the user feels they are in: before 04:00 it is still yesterday. */
export function todayKey(now: Date, tz: string): string {
  return dayKey(new Date(now.getTime() - 4 * 3_600_000), tz);
}

export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 86_400_000);

/** ISO weekday: 1 is Monday, 7 is Sunday. */
export const isoWeekday = (key: string) => ((new Date(`${key}T00:00Z`).getUTCDay() + 6) % 7) + 1;

/** Wall-clock time in the user's zone to a UTC ISO string. */
export function fromLocal(day: string, clock: string, tz: string): string {
  const wall = Date.parse(`${day}T${clock.length === 5 ? `${clock}:00` : clock}Z`);
  // Two passes settle the offset on both sides of a daylight-saving change.
  let guess = wall;
  for (let i = 0; i < 2; i += 1) {
    const p = localParts(new Date(guess), tz);
    const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += wall - seen;
  }
  return new Date(guess).toISOString();
}

export function clock(value: string | Date, tz: string): string {
  const { hour, minute } = localParts(value, tz);
  const minutes = minute ? `:${two(minute)}` : "";
  return `${hour % 12 || 12}${minutes} ${hour < 12 ? "AM" : "PM"}`;
}

/** 'HH:MM' for form fields. */
export function clock24(value: string | Date, tz: string): string {
  const { hour, minute } = localParts(value, tz);
  return `${two(hour)}:${two(minute)}`;
}

const utc = (key: string) => new Date(`${key}T12:00:00Z`);
export const weekday = (key: string, style: "long" | "short" | "narrow" = "long") =>
  format("UTC", { weekday: style }).format(utc(key));
export const dayNumber = (key: string) => Number(key.slice(8));
export const monthName = (key: string) => format("UTC", { month: "long" }).format(utc(key));
export const longDay = (key: string) => `${weekday(key)}, ${dayNumber(key)} ${monthName(key)}`;
export const shortDay = (key: string) =>
  `${weekday(key, "short")} ${dayNumber(key)} ${format("UTC", { month: "short" }).format(utc(key))}`;

/** 'Today', 'Tomorrow', 'Thursday' or '4 March', relative to the user's day. */
export function relativeDay(value: string | Date, tz: string, now = new Date()): string {
  const key = dayKey(value, tz);
  const gap = daysBetween(todayKey(now, tz), key);
  if (gap === 0) return "Today";
  if (gap === 1) return "Tomorrow";
  if (gap === -1) return "Yesterday";
  if (gap > 1 && gap < 7) return weekday(key);
  return `${dayNumber(key)} ${monthName(key)}`;
}

/** The same day in the middle of a sentence: "tomorrow", but still "Thursday". */
export const midSentence = (text: string) =>
  text.replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());

/** 'Tomorrow at 6 PM', or only the day for an end-of-day deadline. */
export function when(value: string | Date, tz: string, now = new Date()): string {
  const { hour, minute } = localParts(value, tz);
  const day = relativeDay(value, tz, now);
  return hour === 23 && minute === 59 ? day : `${day} at ${clock(value, tz)}`;
}

export function duration(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole} min`;
  const rest = whole % 60;
  return rest ? `${Math.floor(whole / 60)} h ${rest} min` : `${Math.floor(whole / 60)} h`;
}

export const minutesBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / 60_000;

export function ago(value: string, now = new Date()): string {
  const minutes = Math.round((now.getTime() - Date.parse(value)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  const days = Math.round(minutes / 1440);
  return days === 1 ? "yesterday" : `${days} days ago`;
}
