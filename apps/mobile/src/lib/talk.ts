import {
  type Command,
  type VoiceAnswer,
  type VoicePorts,
  createVoiceSession,
  deviceEngine,
  liveEngine,
} from "@alita/api-client";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useSyncExternalStore } from "react";
import { AppRegistry } from "react-native";
import { BACKGROUND, native } from "../../modules/alita-voice";
import { calls } from "./data";
import { phoneEar } from "./ear";
import { phoneSound } from "./live-sound";
import { speaker, voiceDraft } from "./voice";

/** What a conversation needs from the app around it. */
export interface Hands {
  lang: string;
  voice: string | null;
  names: readonly string[];
  /** Google hears and speaks. Off: only this phone does. */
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

/** One conversation for the whole app. It goes on while screens come and go. */
export const talk = createVoiceSession({
  engines: [
    {
      name: "live",
      open: async (mode, events) => {
        const sound = hands?.live ? phoneSound() : null;
        if (!sound) return null;
        return liveEngine(sound, (m) => calls.voiceSession(m)).open(mode, events);
      },
    },
    deviceEngine(
      () => phoneEar,
      {
        speak: (text) => speaker.say(text, hands?.lang ?? "en-US", hands?.voice),
        stop: () => speaker.stop(),
      },
      () => ({ lang: hands?.lang ?? "en-US", names: hands?.names }),
    ),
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

/** Resolves when nobody is talking any more. */
const over = () =>
  new Promise<void>((done) => {
    if (talk.read().phase === "off") return done();
    const stop = talk.subscribe(() => {
      if (talk.read().phase !== "off") return;
      stop();
      done();
    });
  });
// Android stops a hidden app's timers unless it runs a task. The service starts this one.
AppRegistry.registerHeadlessTask(BACKGROUND, () => over);
native?.addListener("onEnd", () => talk.stop()); // pressed on the notification
native?.addListener("onCalled", () => {
  if (hands) void talk.start();
});

const AWAKE = "alita-talking";
let awake = false;
talk.subscribe(() => {
  const on = talk.read().phase !== "off";
  if (on === awake) return;
  awake = on;
  void (on ? activateKeepAwakeAsync(AWAKE) : deactivateKeepAwake(AWAKE)).catch(() => undefined);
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
