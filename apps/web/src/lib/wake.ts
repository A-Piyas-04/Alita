"use client";

import { called } from "@alita/api-client";
import { useEffect, useState } from "react";
import { createStored } from "./browser";
import { useMe } from "./data";
import { talk, useTalk } from "./talk";

/** Newer browsers can recognise speech without sending it anywhere. Only those may wait for her name. */
interface LocalRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  start(): void;
  abort(): void;
  onresult:
    | ((e: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string } }> }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
interface LocalRecognitionClass {
  new (): LocalRecognition;
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (o: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
}
const local = (): LocalRecognitionClass | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as Record<string, LocalRecognitionClass | undefined>;
  const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Speech?.available ? Speech : undefined;
};
const canHear = async (lang: string) =>
  (await local()
    ?.available?.({ langs: [lang], processLocally: true })
    .catch(() => "unavailable")) ?? "unavailable";

/** Kept on this device: another browser may not be able to. */
const wanted = createStored("alita-wake", false);
const AGAIN = 400;

/** Waits for "Hey ALITA" while the app is on screen and nobody is talking to her. */
export function useWake() {
  const on = wanted.useValue();
  const lang = useMe().data?.voice_lang ?? "en-US";
  const free = useTalk().phase === "off";
  useEffect(() => {
    if (!on || !free) return;
    let over = false;
    let ears: LocalRecognition | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const listen = async () => {
      const Speech = local();
      if (over || !Speech || document.hidden || (await canHear(lang)) !== "available") return;
      if (over) return;
      ears = new Speech();
      ears.lang = lang;
      ears.continuous = ears.interimResults = true;
      ears.processLocally = true;
      ears.onresult = ({ resultIndex, results }) => {
        let text = "";
        for (let i = resultIndex; i < results.length; i += 1) text += results[i]![0].transcript;
        if (!called(text)) return;
        over = true;
        ears?.abort();
        void talk.start();
      };
      ears.onerror = ({ error }) => {
        if (error === "not-allowed" || error === "service-not-allowed") over = true;
      };
      ears.onend = () => {
        if (!over) timer = setTimeout(() => void listen(), AGAIN);
      };
      ears.start();
    };
    const seen = () => {
      if (document.hidden) ears?.abort();
      else void listen();
    };
    void listen();
    document.addEventListener("visibilitychange", seen);
    return () => {
      over = true;
      clearTimeout(timer);
      ears?.abort();
      document.removeEventListener("visibilitychange", seen);
    };
  }, [on, free, lang]);
}

export function useWakeSetting(lang: string) {
  const on = wanted.useValue();
  const [state, setState] = useState("unavailable");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    void canHear(lang).then((s) => !gone && setState(s));
    return () => {
      gone = true;
    };
  }, [lang]);
  const set = async (to: boolean) => {
    if (to && state !== "available") {
      setBusy(true);
      const ready = await local()
        ?.install?.({ langs: [lang], processLocally: true })
        .catch(() => false);
      setBusy(false);
      if (!ready) return;
      setState("available");
    }
    wanted.write(to);
  };
  return { can: state !== "unavailable", on, busy, set };
}
