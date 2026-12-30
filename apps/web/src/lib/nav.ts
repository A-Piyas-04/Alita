import {
  Activity,
  Brain,
  BriefcaseBusiness,
  CalendarDays,
  Compass,
  Files,
  LayoutGrid,
  MessageCircle,
  Settings,
  Sun,
  Users,
} from "lucide-react";

const today = { href: "/today", label: "Today", icon: Sun };
const chat = { href: "/chat", label: "Chat", icon: MessageCircle };
const planner = { href: "/planner", label: "Planner", icon: CalendarDays };
const life = { href: "/life", label: "Life Hub", icon: Compass };
const memory = { href: "/memory", label: "Memory", icon: Brain };
const work = { href: "/work", label: "Work", icon: BriefcaseBusiness };
const files = { href: "/files", label: "Files", icon: Files };
const agents = { href: "/agents", label: "Agents", icon: Users };
const activity = { href: "/activity", label: "Activity", icon: Activity };
const settings = { href: "/settings", label: "Settings", icon: Settings };

/** What you do every day, what ALITA knows about you, and what she does for you. */
export const SIDEBAR = [
  [today, chat, planner],
  [life, memory, files],
  [work, agents, activity],
] as const;
export const SETTINGS = settings;

/** Two on each side of the Orbit, which opens the chat. */
export const TABS = [
  today,
  planner,
  chat,
  { ...life, label: "Life" },
  { href: "/profile", label: "More", icon: LayoutGrid },
] as const;

/** What lives behind More on small screens. */
export const NESTED = [
  { ...work, hint: "What I do on my own" },
  { ...agents, hint: "Who does what for you" },
  { ...activity, hint: "What changed, and why" },
  { ...memory, hint: "Everything I know" },
  { ...files, hint: "Yours, and what I made" },
  { ...settings, hint: "Voice, times, privacy" },
] as const;

export const isActive = (path: string, href: string) =>
  path === href || path.startsWith(`${href}/`);

/** Left to right, so a neighbour comes from its own side. */
export const ORDER = [
  "/today",
  "/planner",
  "/chat",
  "/life",
  "/profile",
  "/memory",
  "/files",
  "/work",
  "/agents",
  "/activity",
  "/settings",
];
/** On phones these open from More, so they lie one step deeper than their address says. */
export const DEEPER = ["/memory", "/files", "/work", "/agents", "/activity", "/settings"];
