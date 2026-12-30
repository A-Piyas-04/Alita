import type {
  AgentSlug,
  Approval,
  Capacity,
  Card,
  HowItWent,
  Memory,
  OwnReminder,
  Profile,
  Style,
  Task,
} from "./types";
import { duration } from "./time";

/** Words both apps use for the same thing. */
export const IMPORTANCE = ["", "Can wait", "Minor", "Normal", "Important", "Vital"] as const;
export const CONSEQUENCE = [
  "Nothing much",
  "A small nuisance",
  "A real problem",
  "Serious trouble",
] as const;

export const MEMORY_KINDS: readonly { value: Memory["kind"]; label: string; one: string }[] = [
  { value: "fact", label: "Facts", one: "Fact" },
  { value: "preference", label: "Preferences", one: "Preference" },
  { value: "relationship", label: "People", one: "About someone" },
  { value: "goal", label: "Goals", one: "Goal" },
  { value: "commitment", label: "Promises", one: "Promise" },
  { value: "decision", label: "Decisions", one: "Decision" },
  { value: "behavior", label: "Habits I've noticed", one: "Habit I've noticed" },
  { value: "episode", label: "What happened", one: "Something that happened" },
];

export const PARTS_OF_DAY = [
  { id: "morning", name: "In the morning" },
  { id: "afternoon", name: "In the afternoon" },
  { id: "evening", name: "In the evening" },
] as const;
export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480] as const;
export const REPEAT_DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
] as const;

const YES: Record<string, string> = {
  "profile.change": "Yes, change it",
  "draft.approve": "Approve the message",
  "commitment.cancel": "Yes, cancel the promise",
  "commitment.fulfil": "Yes, delivered",
  "task.change": "Yes, change it",
  "event.move": "Yes, move it",
  "event.cancel": "Yes, cancel the event",
  "memory.replace": "Yes, correct it",
  "plan.apply": "Apply this plan",
  "calendar.push": "Add it to Google Calendar",
  bulk: "Yes, do all of it",
};
/** The button says what will happen. */
export const yesLabel = (approval: Pick<Approval, "action_type">) =>
  YES[approval.action_type] ?? "Yes, do it";

export const freeText = (day: Pick<Capacity, "open" | "usable">) =>
  day.usable === 0 ? "No work time" : `${roughly(day.open)} free of ${roughly(day.usable)}`;

/** To the half hour. Nobody plans a day by the minute. */
export function roughly(minutes: number): string {
  const halves = Math.round(minutes / 30);
  return halves === 1 || minutes < 15 ? duration(halves * 30) : `${halves / 2} h`;
}

export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const ORDER: Record<Task["status"], number> = {
  in_progress: 0,
  todo: 1,
  delegated: 2,
  done: 3,
  cancelled: 4,
};
/** At risk first, then by deadline, then by weight. */
export function byUrgency(a: Task, b: Task): number {
  if (a.at_risk !== b.at_risk) return a.at_risk ? -1 : 1;
  const due = (t: Task) => (t.due_at ? Date.parse(t.due_at) : Number.MAX_SAFE_INTEGER);
  return due(a) - due(b) || b.importance - a.importance || ORDER[a.status] - ORDER[b.status];
}

/** Only what the user changed, so two devices editing different things don't undo each other. */
export function changed<T extends object>(before: Partial<T>, after: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    const [was, now] = [before[key] ?? null, after[key] ?? null];
    if (JSON.stringify(was) !== JSON.stringify(now)) out[key] = after[key];
  }
  return out;
}

/** The switches under Settings > Notifications. Keys match what the server sends about. */
export const NUDGES: readonly { kinds: readonly string[]; label: string; hint?: string }[] = [
  { kinds: ["event_reminder"], label: "Events coming up", hint: "15 minutes before." },
  { kinds: ["work_reminder"], label: "When planned work starts" },
  { kinds: ["check_in"], label: "How planned work went" },
  { kinds: ["question"], label: "Questions I'd like to ask you" },
  { kinds: ["plan_changed", "thought"], label: "What I moved, and what I noticed" },
  { kinds: ["deadline_soon", "deadline_at_risk"], label: "Deadlines" },
  { kinds: ["commitment_overdue", "follow_up_due"], label: "Promises and answers you wait for" },
  { kinds: ["conflict", "overload"], label: "Overlaps and days that are too full" },
  { kinds: ["work_done", "work_ask"], label: "Work I did for you, and what needs your OK" },
  { kinds: ["postponed", "blocking"], label: "Work that keeps slipping" },
  { kinds: ["brief.morning"], label: "Morning brief" },
  { kinds: ["review.evening"], label: "Evening review" },
  { kinds: ["review.weekly"], label: "Weekly review" },
];

/** How closely she stays on it. */
export const FOLLOW_UP: readonly { value: Profile["follow_up"]; label: string; hint: string }[] = [
  {
    value: "close",
    label: "Closely",
    hint: "I say when each thing starts, and ask how it went.",
  },
  {
    value: "steady",
    label: "Now and then",
    hint: "I say what starts the day and what you pinned, and ask how it went.",
  },
  { value: "light", label: "Lightly", hint: "Only what you pinned. I don't ask." },
];

export const REPEATS: readonly { value: OwnReminder["repeats"]; label: string }[] = [
  { value: "none", label: "Once" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "On weekdays" },
  { value: "weekly", label: "Every week" },
];

type Choice<K extends keyof Style> = readonly {
  value: NonNullable<Style[K]>;
  label: string;
  hint: string;
}[];
/** How she talks. The model is told, and code sees to the length of what is said aloud. */
export const ANSWERS: Choice<"answers"> = [
  { value: "short", label: "Short", hint: "One or two sentences." },
  { value: "normal", label: "Normal", hint: "As long as it takes, and no longer." },
  { value: "full", label: "Full", hint: "With the reasons behind it." },
];
export const TONES: Choice<"tone"> = [
  { value: "warm", label: "Warm", hint: "Like a friend who has it under control." },
  { value: "plain", label: "Plain", hint: "Facts, no small talk." },
  { value: "playful", label: "Playful", hint: "A little wit now and then." },
];
export const PUSHBACK: Choice<"pushback"> = [
  { value: "gentle", label: "Gently", hint: "I mention it once." },
  { value: "honest", label: "Honestly", hint: "I say what I think, and why." },
  { value: "tough", label: "Tough", hint: "I don't let you off the hook." },
];
export const LIVE_VOICES: Choice<"voice"> = [
  { value: "Kore", label: "Kore", hint: "Clear and firm" },
  { value: "Aoede", label: "Aoede", hint: "Light and easy" },
  { value: "Puck", label: "Puck", hint: "Upbeat" },
  { value: "Charon", label: "Charon", hint: "Deep and calm" },
];

/** What a person can say about work whose time is over. */
export const HOW_IT_WENT: readonly { value: HowItWent; label: string }[] = [
  { value: "finished", label: "Finished it" },
  { value: "progress", label: "Made progress" },
  { value: "missed", label: "Didn't get to it" },
];

export const AGENTS: Record<AgentSlug, string> = {
  planning: "Planning",
  memory: "Memory",
  monitoring: "Monitoring",
  communication: "Communication",
  decision: "Decision",
  goal: "Goals",
  personal_life: "Personal life",
  research: "Research",
  automation: "Automation",
};

export const PRIVACY =
  "To think, ALITA sends your messages and relevant parts of your schedule and memories to Google's Gemini. On the free plan, Google may use that content to improve its products, and people may review it. Don't share passwords, ID numbers or anything you need kept secret. Things you mark private never leave your ALITA database.";
export const VOICE_PRIVACY =
  "When you talk, your browser or phone turns speech into words. Chrome and Android may do that on Google's servers. ALITA never stores the sound.";

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/** For devices that can't list their own time zones. One per clock most people live on. */
export const ZONES = [
  "Pacific/Honolulu",
  "America/Anchorage",
  "America/Los_Angeles",
  "America/Denver",
  "America/Phoenix",
  "America/Chicago",
  "America/Mexico_City",
  "America/New_York",
  "America/Toronto",
  "America/Bogota",
  "America/Lima",
  "America/Halifax",
  "America/Caracas",
  "America/Santiago",
  "America/St_Johns",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "Atlantic/Azores",
  "UTC",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Lisbon",
  "Africa/Lagos",
  "Africa/Casablanca",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Europe/Stockholm",
  "Europe/Warsaw",
  "Europe/Athens",
  "Europe/Kyiv",
  "Europe/Helsinki",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Asia/Jerusalem",
  "Europe/Istanbul",
  "Europe/Moscow",
  "Africa/Nairobi",
  "Asia/Riyadh",
  "Asia/Qatar",
  "Asia/Tehran",
  "Asia/Dubai",
  "Asia/Kabul",
  "Asia/Karachi",
  "Asia/Tashkent",
  "Asia/Kolkata",
  "Asia/Colombo",
  "Asia/Kathmandu",
  "Asia/Dhaka",
  "Asia/Yangon",
  "Asia/Bangkok",
  "Asia/Jakarta",
  "Asia/Ho_Chi_Minh",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Singapore",
  "Asia/Kuala_Lumpur",
  "Asia/Manila",
  "Australia/Perth",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Adelaide",
  "Australia/Brisbane",
  "Australia/Sydney",
  "Pacific/Auckland",
] as const;

/** What went wrong at the door, by Supabase's error code. */
export const SIGN_IN_WORDS: Record<string, string> = {
  invalid_credentials: "That email and password don't match.",
  user_already_exists: "There's already an account with this email. Sign in instead.",
  email_exists: "There's already an account with this email. Sign in instead.",
  weak_password: "Pick a password with at least 8 characters.",
  signup_disabled: "New accounts are closed. Ask the owner to let you in.",
  email_not_confirmed: "Open the link in the email we sent you, then sign in.",
  over_request_rate_limit: "Too many tries. Wait a minute, then try again.",
};

/** What became of a card, once it no longer asks anything. */
export const CARD_STATE: Record<NonNullable<Card["state"]>, string> = {
  undone: "Undone",
  approved: "You said yes",
  rejected: "You said no",
  expired: "Out of date",
  answered: "Answered",
  skipped: "Skipped",
  done: "Done",
  missed: "Didn't happen",
  moved: "Planned again",
  working: "On it",
  failed: "It didn't work",
  unsure: "I can't tell whether it happened. Please look for yourself.",
  stopped: "Stopped",
};
