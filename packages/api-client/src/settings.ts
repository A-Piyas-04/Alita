import { clock } from "./time";
import type { Profile } from "./types";
import { LANGUAGES } from "./voice";

const said = (time: string) => clock(`2026-01-01T${time.slice(0, 5)}:00Z`, "UTC");

/** Settings by subject. Each says where it stands, so most visits end at the list. */
export const SETTINGS_PARTS = [
  {
    id: "profile",
    label: "You and your time",
    now: (me: Profile) => `Work from ${said(me.work_start)} to ${said(me.work_end)}`,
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
    now: (me: Profile) => `Brief at ${said(me.briefing_time)}, quiet from ${said(me.quiet_start)}`,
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
  { id: "ai", label: "AI status", now: () => "What I've used today" },
  { id: "privacy", label: "Privacy and account", now: () => "Your data, sign out, delete" },
] as const;
export type SettingsPart = (typeof SETTINGS_PARTS)[number]["id"];
export const isSettingsPart = (id: string | null | undefined): id is SettingsPart =>
  SETTINGS_PARTS.some((p) => p.id === id);
