import { pickVoice, speakable } from "@alita/api-client";
import * as Speech from "expo-speech";
import {
  type ExpoSpeechRecognitionErrorCode,
  ExpoSpeechRecognitionModule as Ear,
} from "expo-speech-recognition";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";

// ---------------------------------------------------------------- listening
const NO_MICROPHONE = "I need the microphone for that. Allow it in your phone's settings.";
const NO_LANGUAGE =
  "This phone can't turn that language into text yet. Add it in Google's voice settings, or type.";
const PROBLEM: Partial<Record<ExpoSpeechRecognitionErrorCode, string>> = {
  "not-allowed": NO_MICROPHONE,
  "service-not-allowed": "This phone has no speech recognition switched on. Typing works.",
  "language-not-supported": NO_LANGUAGE,
  network: "I need a connection to hear you. Type it, and I'll get it later.",
};
/** Pauses, not problems. The recogniser starts again. */
const PAUSES = new Set<string>(["no-speech", "speech-timeout", "aborted"]);
const QUIET_AFTER = 3000;
const DEAF_AFTER = 2000;
const CONTINUOUS_SINCE = 33;

export interface Listening {
  active: boolean;
  text: string;
  level: number;
  quiet: boolean;
  problem: string | null;
}
const SILENT: Listening = { active: false, text: "", level: 0, quiet: false, problem: null };

/** Android lists what it can hear from version 13 on. Before that, trying is the only way. */
async function canHear(lang: string) {
  try {
    const { locales } = await Ear.getSupportedLocales({});
    const base = lang.slice(0, 2).toLowerCase();
    return !locales.length || locales.some((l) => l.toLowerCase().startsWith(base));
  } catch {
    return true;
  }
}

/** A live transcript that goes on until the user says it's done. */
export function useListening(
  lang: string,
  names: readonly string[],
  onText: (text: string) => void,
) {
  const [state, setState] = useState<Listening>(SILENT);
  const stopper = useRef<((keep: boolean) => void) | null>(null);
  useEffect(() => () => stopper.current?.(false), []);

  const start = useCallback(async () => {
    if (stopper.current) return;
    speaker.stop();
    const fail = (problem: string) => setState({ ...SILENT, problem });
    if (!Ear.isRecognitionAvailable())
      return fail("This phone has no speech recognition. Typing works.");
    if (!(await Ear.requestPermissionsAsync()).granted) return fail(NO_MICROPHONE);
    if (!(await canHear(lang))) return fail(NO_LANGUAGE);

    let settled = "";
    let interim = "";
    let open = true;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const said = () => `${settled} ${interim}`.trim();
    const settle = () => {
      settled = said();
      interim = "";
    };
    const hush = () => {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => setState((s) => ({ ...s, quiet: true })), QUIET_AFTER);
    };
    // Some recognisers stop after a silence and tell nobody. While they work they report the
    // loudness ten times a second, so a gap means that nobody is listening any more.
    let pulse: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(pulse);
      pulse = setTimeout(() => Ear.abort(), DEAF_AFTER);
    };
    const listen = () => {
      clearTimeout(pulse);
      Ear.start({
        lang,
        interimResults: true,
        continuous: Number(Platform.Version) >= CONTINUOUS_SINCE,
        contextualStrings: [...names],
        volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
      });
    };
    const subs = [
      Ear.addListener("result", ({ isFinal, results }) => {
        interim = results[0]?.transcript ?? "";
        if (isFinal) settle();
        setState((s) => ({ ...s, text: said(), quiet: false }));
        hush();
      }),
      Ear.addListener("volumechange", ({ value }) => {
        alive();
        setState((s) => ({ ...s, level: Math.max(0, Math.min(1, value / 10)) }));
      }),
      Ear.addListener("error", ({ error }) => {
        if (PAUSES.has(error)) return;
        // What was already heard is worth keeping, whatever went wrong after it.
        const heard = said();
        finish();
        fail(PROBLEM[error] ?? "I couldn't hear that. Try again, or type it.");
        if (heard) onText(heard);
      }),
      // Older phones stop on their own after every pause. Keep going until the user says so.
      Ear.addListener("end", () => {
        settle();
        if (open) listen();
      }),
      // Nobody expects a phone in their pocket to be listening.
      AppState.addEventListener("change", (now) => now !== "active" && stopper.current?.(true)),
    ];
    const finish = () => {
      open = false;
      clearTimeout(quietTimer);
      clearTimeout(pulse);
      for (const s of subs) s.remove();
      stopper.current = null;
    };
    stopper.current = (keep) => {
      finish();
      Ear.abort();
      setState(SILENT);
      const text = said();
      if (keep && text) onText(text);
    };
    setState({ ...SILENT, active: true });
    listen();
    hush();
  }, [lang, names, onText]);
  const stop = useCallback((keep = true) => stopper.current?.(keep), []);
  return { ...state, start, stop };
}

// ---------------------------------------------------------------- speaking
export interface Voice {
  id: string;
  name: string;
  lang: string;
}
const listeners = new Set<() => void>();
let speaking = false;
let voices: Voice[] = [];
const tell = () => {
  for (const l of listeners) l();
};
const set = (value: boolean) => {
  if (speaking === value) return;
  speaking = value;
  tell();
};
async function readVoices() {
  try {
    const all = await Speech.getAvailableVoicesAsync();
    voices = all.map((v) => ({ id: v.identifier, name: v.name, lang: v.language }));
    tell();
  } catch {
    // No voices to offer. The phone's own default still speaks.
  }
}
const subscribe = (l: () => void) => {
  if (!voices.length) void readVoices();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

let turn = 0;
export const speaker = {
  say(text: string, lang: string, chosen?: string | null) {
    void Speech.stop();
    const best = pickVoice(voices, lang, chosen);
    // Stopping the last one is reported late, and mustn't silence this one.
    const mine = ++turn;
    const over = () => {
      if (turn === mine) set(false);
    };
    set(true);
    Speech.speak(speakable(text).slice(0, Speech.maxSpeechInputLength), {
      language: best?.lang ?? lang,
      voice: best?.id,
      onDone: over,
      onStopped: over,
      onError: over,
    });
  },
  stop() {
    if (speaking) void Speech.stop();
    set(false);
  },
};
export const useSpeaking = () =>
  useSyncExternalStore(
    subscribe,
    () => speaking,
    () => false,
  );
export const useVoices = () =>
  useSyncExternalStore(
    subscribe,
    () => voices,
    () => voices,
  );
