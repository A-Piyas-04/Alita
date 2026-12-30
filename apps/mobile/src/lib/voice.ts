import { type EarRun, type VoiceDraft, pickVoice, speakable } from "@alita/api-client";
import * as Speech from "expo-speech";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { phoneEar } from "./ear";
import { createStored } from "./stored";

// ---------------------------------------------------------------- listening
const QUIET_AFTER = 3000;

export interface Listening {
  active: boolean;
  text: string;
  level: number;
  quiet: boolean;
  problem: string | null;
}
const SILENT: Listening = { active: false, text: "", level: 0, quiet: false, problem: null };

/** What was said and not used yet. It outlives a cancel, the back button and a restart. */
export const voiceDraft = createStored<VoiceDraft | null>("voice-draft", null);

/** A live transcript that goes on until the user says it's done. */
export function useListening(
  lang: string,
  names: readonly string[],
  onText: (text: string) => void,
) {
  const [state, setState] = useState<Listening>(SILENT);
  const run = useRef<EarRun | null>(null);
  const busy = useRef(false);
  const quiet = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(quiet.current);
      run.current?.cancel();
    },
    [],
  );
  const deliver = useCallback(
    (text: string) => {
      voiceDraft.write(null);
      if (text) onText(text);
    },
    [onText],
  );

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    speaker.stop();
    let heard = "";
    const hush = () => {
      clearTimeout(quiet.current);
      quiet.current = setTimeout(() => setState((s) => ({ ...s, quiet: true })), QUIET_AFTER);
    };
    run.current = await phoneEar.start(
      { lang, names },
      {
        onText: (text) => {
          heard = text;
          voiceDraft.write(text ? { text, at: new Date().toISOString() } : null);
          setState((s) => ({ ...s, text, quiet: false }));
          hush();
        },
        onLevel: (level) => setState((s) => ({ ...s, level })),
        onProblem: (problem) => {
          run.current = null;
          busy.current = false;
          clearTimeout(quiet.current);
          setState({ ...SILENT, problem });
          // What was already heard is worth keeping, whatever went wrong after it.
          if (heard) deliver(heard);
        },
      },
    );
    if (!run.current) return;
    setState({ ...SILENT, active: true });
    hush();
  }, [lang, names, deliver]);
  const stop = useCallback(
    async (keep = true) => {
      const now = run.current;
      run.current = null;
      busy.current = false;
      clearTimeout(quiet.current);
      setState(SILENT);
      if (!now) return;
      if (keep) deliver(await now.stop());
      else now.cancel();
    },
    [deliver],
  );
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
  /** Resolves when it has been said, or was stopped. */
  say(text: string, lang: string, chosen?: string | null): Promise<void> {
    void Speech.stop();
    const best = pickVoice(voices, lang, chosen);
    // Stopping the last one is reported late, and mustn't silence this one.
    const mine = ++turn;
    set(true);
    return new Promise((resolve) => {
      const over = () => {
        if (turn === mine) set(false);
        resolve();
      };
      Speech.speak(speakable(text).slice(0, Speech.maxSpeechInputLength), {
        language: best?.lang ?? lang,
        voice: best?.id,
        onDone: over,
        onStopped: over,
        onError: over,
      });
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
