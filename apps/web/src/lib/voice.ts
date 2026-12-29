"use client";

import {
  type EarRun,
  type VoiceDraft,
  inSentences,
  joined,
  messageOf,
  pickVoice,
  speakable,
} from "@alita/api-client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createStored } from "./browser";
import { browserEar, writeDown } from "./ear";
import { type Piece, dropPiece, keptPieces } from "./recordings";

// ---------------------------------------------------------------- listening
const QUIET_AFTER = 3000;

export interface Listening {
  active: boolean;
  /** Recording without a live transcript, because this browser can't make one. */
  blind: boolean;
  text: string;
  level: number;
  quiet: boolean;
  busy: boolean;
  problem: string | null;
}
const SILENT: Listening = {
  active: false,
  blind: false,
  text: "",
  level: 0,
  quiet: false,
  busy: false,
  problem: null,
};

/** What was said and not used yet. It outlives a cancel, a crash and a closed tab. */
export const voiceDraft = createStored<VoiceDraft | null>("alita-voice-draft", null);

/** Speech into words, for as long as it takes. Nothing that was heard is ever thrown away. */
export function useListening(lang: string, onText: (text: string) => void) {
  const [state, setState] = useState<Listening>(SILENT);
  const run = useRef<EarRun | null>(null);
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
    if (run.current) return;
    speaker.stop();
    const ear = browserEar();
    if (!ear)
      return setState({
        ...SILENT,
        problem: "This browser can't use the microphone. Typing works.",
      });
    let heard = "";
    const hush = () => {
      clearTimeout(quiet.current);
      quiet.current = setTimeout(() => setState((s) => ({ ...s, quiet: true })), QUIET_AFTER);
    };
    setState({ ...SILENT, active: true, blind: ear.blind });
    hush();
    run.current = await ear.start(
      { lang },
      {
        onText: (text) => {
          heard = text;
          voiceDraft.write(text ? { text, at: new Date().toISOString() } : null);
          setState((s) => ({ ...s, text, quiet: false }));
          hush();
        },
        onLevel: (level) => setState((s) => ({ ...s, level })),
        // A recogniser that gave up was replaced by a recording.
        onWriting: () => setState((s) => ({ ...s, blind: true })),
        onProblem: (problem) => {
          // While stopping, whoever stopped it takes what was heard.
          const alone = run.current !== null;
          run.current = null;
          clearTimeout(quiet.current);
          setState({ ...SILENT, problem });
          if (alone) deliver(heard);
        },
      },
    );
  }, [lang, deliver]);
  const stop = useCallback(
    async (keep = true) => {
      const now = run.current;
      run.current = null;
      clearTimeout(quiet.current);
      if (!now) return setState((s) => ({ ...SILENT, problem: s.problem }));
      if (!keep) {
        now.cancel();
        return setState(SILENT);
      }
      setState((s) => ({ ...s, busy: s.blind, level: 0 }));
      const text = await now.stop();
      setState((s) => ({
        ...SILENT,
        problem: s.problem ?? (text || !s.blind ? null : "I didn't hear anything."),
      }));
      deliver(text);
    },
    [deliver],
  );
  return { ...state, start, stop };
}

/** Recordings that couldn't be written down when they were made. */
export function useKeptRecordings(onText: (text: string) => void) {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const look = useCallback(() => void keptPieces().then(setPieces), []);
  useEffect(look, [look]);
  const write = async () => {
    setBusy(true);
    setProblem(null);
    let text = "";
    try {
      for (const piece of pieces) text = joined(text, await writeDown(piece));
    } catch (error) {
      setProblem(messageOf(error));
    }
    setBusy(false);
    look();
    if (text) onText(text);
  };
  const drop = async () => {
    for (const { id } of pieces) await dropPiece(id);
    look();
  };
  return { count: pieces.length, busy, problem, look, write, drop };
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
  if (speaking !== value) {
    speaking = value;
    tell();
  }
};
const synth = () => (typeof window === "undefined" ? undefined : window.speechSynthesis);
const readVoices = () => {
  voices = (synth()?.getVoices() ?? []).map((v) => ({
    id: v.voiceURI,
    name: v.name,
    lang: v.lang,
  }));
  tell();
};
const subscribe = (l: () => void) => {
  if (!listeners.size) {
    readVoices();
    synth()?.addEventListener("voiceschanged", readVoices);
  }
  listeners.add(l);
  return () => listeners.delete(l);
};

let finished: () => void = () => undefined;

export const speaker = {
  /** Resolves when it has been said, or was stopped. */
  say(text: string, lang: string, chosen?: string | null): Promise<void> {
    const engine = synth();
    finished();
    engine?.cancel();
    const parts = inSentences(speakable(text));
    if (!engine || !parts.length) return Promise.resolve();
    const best = pickVoice(voices, lang, chosen);
    const voice = engine.getVoices().find((v) => v.voiceURI === best?.id) ?? null;
    return new Promise((done) => {
      finished = done;
      const over = () => {
        if (finished !== done) return; // something else is being said by now
        set(false);
        done();
      };
      set(true);
      parts.forEach((part, i) => {
        const line = new SpeechSynthesisUtterance(part);
        line.lang = best?.lang ?? lang;
        line.voice = voice;
        line.onerror = over;
        if (i === parts.length - 1) line.onend = over;
        engine.speak(line);
      });
    });
  },
  stop() {
    synth()?.cancel();
    set(false);
    finished();
  },
};
export const useSpeaking = () =>
  useSyncExternalStore(
    subscribe,
    () => speaking,
    () => false,
  );
const NONE: Voice[] = [];
export const useVoices = () =>
  useSyncExternalStore(
    subscribe,
    () => voices,
    () => NONE,
  );
