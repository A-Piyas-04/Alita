import { stepWords } from "../thinking";
import type { VoiceMode } from "./commands";
import type { VoicePhase, VoiceState } from "./session";

export const VOICE_MODES = [
  { value: "quick", label: "Quick", hint: "One thing, one answer, and I'm gone again." },
  { value: "live", label: "Conversation", hint: "We talk until you say goodbye." },
  { value: "dump", label: "Brain dump", hint: "You talk, I listen. Say “that's it” at the end." },
] as const satisfies readonly { value: VoiceMode; label: string; hint: string }[];

const INVITES: Record<VoiceMode, string> = {
  quick: "What can I do?",
  live: "Just talk. You can interrupt me any time.",
  dump: "Say everything that's on your mind. Say “that's it” when you're done.",
};

const TITLES: Record<Exclude<VoicePhase, "working">, string> = {
  off: "",
  connecting: "Getting ready",
  listening: "I'm listening",
  understanding: "One moment",
  speaking: "Speaking",
  permission: "That needs your OK",
  reconnecting: "Connecting again",
  muted: "Muted",
};

/** What a conversation shows: how it stands, and the words that belong to it. */
export function voiceWords(v: VoiceState): { title: string; text: string; whose: "you" | "her" } {
  const title = v.phase === "working" ? stepWords(v.step) : TITLES[v.phase];
  if (v.phase === "muted") return { title, text: "I can't hear you.", whose: "her" };
  if (v.phase === "reconnecting")
    return { title, text: v.heard || "Keep talking, nothing gets lost.", whose: "her" };
  if (v.phase === "speaking") return { title, text: v.saying, whose: "her" };
  if (v.heard) return { title, text: v.heard, whose: "you" };
  return {
    title,
    text: v.phase === "connecting" ? "" : v.saying || INVITES[v.mode],
    whose: "her",
  };
}

export const LIVE_PRIVACY =
  "In a conversation your voice goes straight to Google's Gemini, and only while it's on. ALITA never stores the sound. Don't say passwords or card numbers.";
export const DEVICE_PRIVACY =
  "Your browser or phone turns this into words, sometimes on its maker's servers. ALITA never stores the sound.";
