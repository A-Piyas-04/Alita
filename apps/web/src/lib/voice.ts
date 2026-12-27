"use client";

import { messageOf, pickVoice, speakable } from "@alita/api-client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { calls } from "./data";

// ---------------------------------------------------------------- listening
interface Heard {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Heard> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
type RecognitionClass = new () => Recognition;

const recognitionClass = () => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as Record<string, RecognitionClass | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const canRecord = () =>
  typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

const NO_MICROPHONE = "I need the microphone for that. Allow it in the browser's address bar.";
const QUIET_AFTER = 3000;
const LONGEST = 60_000;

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

/** Live transcript where the browser can, a short recording where it can't. */
export function useListening(lang: string, onText: (text: string) => void) {
  const [state, setState] = useState<Listening>(SILENT);
  const stopper = useRef<((keep: boolean) => void) | null>(null);
  useEffect(() => () => stopper.current?.(false), []);

  const recognise = useCallback(
    (Speech: RecognitionClass) => {
      const engine = new Speech();
      let settled = "";
      let interim = "";
      let open = true;
      let quietTimer: ReturnType<typeof setTimeout> | undefined;
      const hush = () => {
        clearTimeout(quietTimer);
        quietTimer = setTimeout(
          () => setState((s) => ({ ...s, quiet: true, level: 0 })),
          QUIET_AFTER,
        );
      };
      engine.lang = lang;
      engine.continuous = true;
      engine.interimResults = true;
      engine.onresult = (e) => {
        interim = "";
        for (let i = e.resultIndex; i < e.results.length; i += 1) {
          const part = e.results[i]!;
          if (part.isFinal) settled = `${settled} ${part[0].transcript}`.trim();
          else interim += part[0].transcript;
        }
        const text = `${settled} ${interim}`.trim();
        setState((s) => ({ ...s, text, quiet: false, level: 0.35 + (text.length % 7) / 10 }));
        hush();
      };
      engine.onerror = ({ error }) => {
        if (error === "no-speech" || error === "aborted") return;
        open = false;
        const problem =
          error === "not-allowed" || error === "service-not-allowed"
            ? NO_MICROPHONE
            : "I couldn't hear that. Try again, or type it.";
        setState({ ...SILENT, problem });
      };
      // Browsers stop listening on their own after a pause. Keep going until the user says so.
      engine.onend = () => {
        if (interim) {
          settled = `${settled} ${interim}`.trim();
          interim = "";
        }
        if (open) engine.start();
      };
      stopper.current = (keep) => {
        open = false;
        clearTimeout(quietTimer);
        stopper.current = null;
        engine.onend = null;
        engine.stop();
        setState(SILENT);
        const text = `${settled} ${interim}`.trim();
        if (keep && text) onText(text);
      };
      setState({ ...SILENT, active: true });
      engine.start();
      hush();
    },
    [lang, onText],
  );

  const record = useCallback(async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState({ ...SILENT, problem: NO_MICROPHONE });
      return;
    }
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const meter = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0) / 128;
      setState((s) => ({ ...s, level: Math.min(1, peak * 2) }));
    }, 100);
    const limit = setTimeout(() => stopper.current?.(true), LONGEST);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    stopper.current = (keep) => {
      clearInterval(meter);
      clearTimeout(limit);
      stopper.current = null;
      recorder.onstop = async () => {
        for (const track of stream.getTracks()) track.stop();
        void audio.close();
        if (!keep) return setState(SILENT);
        setState({ ...SILENT, active: true, blind: true, busy: true });
        try {
          const { text } = await calls.transcribe(
            new Blob(chunks, { type: recorder.mimeType }),
            lang,
          );
          setState(text ? SILENT : { ...SILENT, problem: "I didn't hear anything." });
          if (text) onText(text);
        } catch (error) {
          setState({ ...SILENT, problem: messageOf(error) });
        }
      };
      recorder.stop();
    };
    recorder.start();
    setState({ ...SILENT, active: true, blind: true });
  }, [lang, onText]);

  const start = useCallback(() => {
    speaker.stop();
    const Speech = recognitionClass();
    if (Speech) recognise(Speech);
    else if (canRecord()) void record();
    else setState({ ...SILENT, problem: "This browser can't use the microphone. Typing works." });
  }, [recognise, record]);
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

export const speaker = {
  say(text: string, lang: string, chosen?: string | null) {
    const engine = synth();
    if (!engine) return;
    engine.cancel();
    const line = new SpeechSynthesisUtterance(speakable(text));
    const best = pickVoice(voices, lang, chosen);
    line.lang = best?.lang ?? lang;
    line.voice = engine.getVoices().find((v) => v.voiceURI === best?.id) ?? null;
    line.onend = line.onerror = () => set(false);
    set(true);
    engine.speak(line);
  },
  stop() {
    synth()?.cancel();
    set(false);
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
