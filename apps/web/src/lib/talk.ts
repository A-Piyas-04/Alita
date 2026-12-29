"use client";

import {
  type Command,
  type VoiceAnswer,
  type VoicePorts,
  createVoiceSession,
  deviceEngine,
  liveEngine,
} from "@alita/api-client";
import { useSyncExternalStore } from "react";
import { calls } from "./data";
import { browserEar } from "./ear";
import { browserSound } from "./live-sound";
import { speaker, voiceDraft } from "./voice";

/** What a conversation needs from the page it happens on. The frame of the app provides it. */
export interface Hands {
  lang: string;
  voice: string | null;
  names: readonly string[];
  /** Google hears and speaks. Off: only this browser does. */
  live: boolean;
  ask: VoicePorts["ask"];
  command: (command: Command) => string | void;
}
let hands: Hands | null = null;
export function lend(to: Hands) {
  hands = to;
  return () => {
    if (hands === to) hands = null;
  };
}

let level = 0;
const hearing = new Set<() => void>();

const device = deviceEngine(
  browserEar,
  {
    speak: (text) => speaker.say(text, hands?.lang ?? "en-US", hands?.voice),
    stop: () => speaker.stop(),
  },
  () => ({ lang: hands?.lang ?? "en-US", names: hands?.names }),
);

/** One conversation for the whole app. It goes on while screens come and go. */
export const talk = createVoiceSession({
  engines: [
    {
      name: "live",
      open: async (mode, events) => {
        const sound = hands?.live && navigator.onLine ? browserSound() : null;
        if (!sound) return null;
        return liveEngine(sound, (m) => calls.voiceSession(m)).open(mode, events);
      },
    },
    device,
  ],
  ask: (text, options): Promise<VoiceAnswer> =>
    hands ? hands.ask(text, options) : Promise.reject(new Error("Nobody is here")),
  command: (command) => hands?.command(command),
  keep: (text) => voiceDraft.write(text ? { text, at: new Date().toISOString() } : null),
  onLevel: (value) => {
    level = value;
    for (const tell of hearing) tell();
  },
});

export const useTalk = () => useSyncExternalStore(talk.subscribe, talk.read, talk.read);
export const useLevel = () =>
  useSyncExternalStore(
    (tell) => {
      hearing.add(tell);
      return () => hearing.delete(tell);
    },
    () => level,
    () => 0,
  );
