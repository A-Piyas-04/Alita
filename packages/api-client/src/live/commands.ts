import type { components } from "../schema";

export type VoiceMode = "quick" | "live" | "dump";
export type Screen = NonNullable<components["schemas"]["UiAction"]["screen"]>;

/** What the device does by itself, at once and without asking anyone. */
export type Command =
  | { do: "stop" | "end" | "mute" | "close" | "back" | "again" | "done" }
  | { do: "mode"; mode: VoiceMode }
  | { do: "scroll"; to: "down" | "up" | "top" | "bottom" }
  | { do: "go"; screen: Screen };

const POLITE = /^(?:(?:hey|ok|okay|alita|aleeta|please|and|now|can you|could you)\s+)+/;
const AFTER = /\s+(?:please|now|alita|aleeta|thanks|thank you|for me)$/;

const SCREENS: Record<string, Screen> = {
  today: "today",
  chat: "chat",
  "the chat": "chat",
  planner: "planner",
  calendar: "planner",
  schedule: "planner",
  tasks: "tasks",
  "task list": "tasks",
  "life hub": "life",
  "my life": "life",
  goals: "life",
  memory: "memory",
  memories: "memory",
  files: "files",
  documents: "files",
  work: "work",
  "work list": "work",
  approvals: "approvals",
  activity: "activity",
  settings: "settings",
};
const NAMES = Object.keys(SCREENS).join("|");

const RULES: [RegExp, (found: RegExpMatchArray) => Command][] = [
  [
    /^(?:stop|stop it|stop talking|be quiet|quiet|shh+|enough|never ?mind|wait|hold on|থামো|চুপ|chup|thamo)$/,
    () => ({ do: "stop" }),
  ],
  [
    /^(?:bye|bye bye|goodbye|good bye|that'?s all for now|end (?:the )?(?:conversation|call|session)|stop listening|go to sleep|we'?re done)$/,
    () => ({ do: "end" }),
  ],
  [/^(?:mute|mute yourself|mute the mic(?:rophone)?|mic off)$/, () => ({ do: "mute" })],
  [/^(?:close|close (?:it|that|this|the panel|the window))$/, () => ({ do: "close" })],
  [/^(?:go back|back)$/, () => ({ do: "back" })],
  [
    /^(?:say (?:that|it) again|repeat(?: that| it)?|what did you say|again)$/,
    () => ({ do: "again" }),
  ],
  [
    /^(?:that'?s (?:it|all|everything)|i'?m done|done|finished|send it|that is all|that was it)$/,
    () => ({ do: "done" }),
  ],
  [
    /^(?:(?:start |switch to |go to )?(?:a )?brain ?dump(?: mode)?|let me (?:empty my head|think out loud)|just listen)$/,
    () => ({ do: "mode", mode: "dump" }),
  ],
  [
    /^(?:(?:switch to |start |back to )?(?:live|conversation)(?: mode)?|let'?s talk|keep listening)$/,
    () => ({ do: "mode", mode: "live" }),
  ],
  [/^(?:quick|quick command)(?: mode)$/, () => ({ do: "mode", mode: "quick" })],
  [
    /^(?:scroll|go|page)(?: all the way)? (down|up)$/,
    ([, to]) => ({ do: "scroll", to: to as "down" | "up" }),
  ],
  [
    /^(?:scroll|go) to the (top|bottom|end)$/,
    ([, to]) => ({ do: "scroll", to: to === "top" ? "top" : "bottom" }),
  ],
  [
    new RegExp(`^(?:open|go to|show(?: me)?|take me to)(?: the| my)? (${NAMES})$`),
    ([, name]) => ({ do: "go", screen: SCREENS[name!]! }),
  ],
];

/** Only a whole sentence is an order. "Stop the newspaper" goes to ALITA. */
export function commandOf(text: string): Command | null {
  let plain = text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  plain = plain.replace(POLITE, "").replace(AFTER, "");
  for (const [rule, make] of RULES) {
    const found = plain.match(rule);
    if (found) return make(found);
  }
  return null;
}

/** Recognisers have never seen her name, so they write down what it sounds like. */
const NAME = "(?:alita|aleeta|alida|elita|alisa|a lita|aaleeta|alitha)";
const WAKES = new RegExp(`(?:^|\\s)(?:hey|hi|okay|ok|hello)[\\s,]+${NAME}(?![\\p{L}])`, "iu");
export const called = (text: string) => WAKES.test(text);
