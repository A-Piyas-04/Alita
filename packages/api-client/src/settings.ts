import type { Profile } from "./types";
import { LANGUAGES } from "./voice";
import { saidTime as said } from "./week";
import { FOLLOW_UP } from "./words";

/** Settings by subject. Each says where it stands, so most visits end at the list. */
export const SETTINGS_PARTS = [
  {
    id: "profile",
    label: "You and your time",
    now: (me: Profile) => `Asleep from ${said(me.sleep_start)} to ${said(me.sleep_end)}`,
  },
  {
    id: "voice",
    label: "Voice",
    now: (me: Profile) =>
      `${LANGUAGES.find((l) => l.code === me.voice_lang)?.label ?? me.voice_lang}, ${me.tts_enabled ? "answers read aloud" : "answers in writing"}`,
  },
  {
    id: "notifications",
    label: "Notifications",
    now: (me: Profile) =>
      `I follow up ${FOLLOW_UP.find((f) => f.value === me.follow_up)!.label.toLowerCase()}, quiet from ${said(me.quiet_start)}`,
  },
  {
    id: "autonomy",
    label: "What I may do alone",
    now: (me: Profile) =>
      me.autonomy.move_flexible_blocks === "auto"
        ? "I move flexible work by myself"
        : "I ask before I move anything",
  },
  { id: "calendar", label: "Calendar", now: () => "Google, or a private link" },
  {
    id: "connections",
    label: "Connections and tools",
    now: () => "GitHub, Gmail, and your own servers",
  },
  { id: "skills", label: "Skills", now: () => "How I do certain kinds of work" },
  { id: "ai", label: "AI status", now: () => "What I've used today" },
  { id: "privacy", label: "Privacy and account", now: () => "Your data, sign out, delete" },
] as const;
export type SettingsPart = (typeof SETTINGS_PARTS)[number]["id"];
export const isSettingsPart = (id: string | null | undefined): id is SettingsPart =>
  SETTINGS_PARTS.some((p) => p.id === id);
