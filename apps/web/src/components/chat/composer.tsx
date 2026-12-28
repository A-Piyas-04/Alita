"use client";

import { LANGUAGES, duration, withSpoken } from "@alita/api-client";
import { ArrowUp, Check, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { composer, onFocusAsked, takeVoiceWish } from "@/lib/ask";
import { useOnline } from "@/lib/browser";
import { useMe } from "@/lib/data";
import { type Listening, useListening, useSpeaking } from "@/lib/voice";
import { OrbitButton, type OrbitState } from "../orbit";
import { useUsage } from "../status";
import { Button, Dialog, IconButton, cx } from "../ui";
import type { Thread } from "./thread";

const LONGEST = 4000;

export function Composer({ thread, big }: { thread: Thread; big?: boolean }) {
  const me = useMe().data;
  const online = useOnline();
  const speaking = useSpeaking();
  const usage = useUsage().data;
  const box = useRef<HTMLTextAreaElement>(null);
  const text = composer.useValue()[thread.thread] ?? "";
  const [spoken, setSpoken] = useState(false);
  const [harder, setHarder] = useState(false);
  const setText = useCallback(
    (value: string) => composer.write({ ...composer.read(), [thread.thread]: value }),
    [thread.thread],
  );
  useEffect(() => onFocusAsked(() => box.current?.focus({ preventScroll: true })), []);
  // Grows with the words, up to a point. A transition of any length would spoil the measuring.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  const { send } = thread;
  const submit = (value: string, voice: boolean) => {
    const clean = value.trim();
    if (!clean) return;
    send(clean.slice(0, LONGEST), { voice, harder });
    setText("");
    setSpoken(false);
    setHarder(false);
  };
  const lang = me?.voice_lang ?? "en-US";
  const heard = (said: string) => {
    const all = withSpoken(composer.read()[thread.thread], said);
    if (me?.voice_send_immediately) return submit(all, true);
    setText(all);
    setSpoken(true);
    requestAnimationFrame(() => box.current?.focus());
  };
  const listening = useListening(lang, heard);
  const { start } = listening;
  useEffect(() => {
    if (takeVoiceWish()) start();
  }, [start]);

  const asleep = usage?.status.state === "out_of_quota" || usage?.status.state === "unavailable";
  const state: OrbitState = listening.active
    ? "listening"
    : thread.thinking
      ? "thinking"
      : speaking
        ? "speaking"
        : !online || asleep
          ? "off"
          : "idle";
  const smart = usage?.models.find((m) => m.role === "smart");
  const canThinkHarder = Boolean(smart?.available) && usage?.status.state === "ready";
  const left = LONGEST - text.length;

  return (
    <div>
      {listening.problem && (
        <p role="alert" className="mb-2 text-label text-danger">
          {listening.problem}
        </p>
      )}
      <form
        className="well field flex items-end gap-1 rounded-sheet p-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          submit(text, spoken);
        }}
      >
        <OrbitButton
          label={state === "off" ? "Talk to ALITA. She'll answer later" : "Talk to ALITA"}
          state={state}
          level={listening.level}
          size={big ? 50 : 46}
          onClick={listening.start}
          className="float size-12"
        />
        <label htmlFor={`say-${thread.thread}`} className="sr-only">
          Message to ALITA
        </label>
        <textarea
          ref={box}
          id={`say-${thread.thread}`}
          rows={1}
          value={text}
          maxLength={LONGEST}
          placeholder="Tell me what's on your plate"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit(text, spoken);
            }
          }}
          className="max-h-[220px] min-h-12 flex-1 resize-none transition-none bg-transparent px-2 py-3 outline-none"
        />
        <IconButton
          label="Send"
          type="submit"
          disabled={!text.trim()}
          size="size-12"
          className={cx("rounded-full", text.trim() && "key key-ink !text-bg [--deep:2px]")}
        >
          <ArrowUp size={20} aria-hidden />
        </IconButton>
      </form>
      {text.trim() && (canThinkHarder || left < 400) && (
        <div className="arrive mt-2 flex flex-wrap items-center gap-x-3 text-caption text-muted">
          {canThinkHarder && (
            <Button
              small
              look={harder ? "quiet" : "bare"}
              aria-pressed={harder}
              onClick={() => setHarder(!harder)}
            >
              {harder ? <Check size={16} aria-hidden /> : <Sparkles size={16} aria-hidden />}
              Think harder
            </Button>
          )}
          {harder && <span className="arrive">Slower, up to a minute</span>}
          {left < 400 && <span className="num ml-auto">{left} characters left</span>}
        </div>
      )}
      {listening.active && <ListeningSheet listening={listening} lang={lang} />}
    </div>
  );
}

/** The live transcript, large, with one obvious way to finish. */
function ListeningSheet({
  listening: l,
  lang,
}: {
  listening: Listening & { stop: (keep?: boolean) => void };
  lang: string;
}) {
  const language = LANGUAGES.find((x) => x.code === lang)?.label ?? lang;
  const hint = l.busy
    ? "Writing down what you said"
    : l.blind
      ? `Recording, up to ${duration(1)}. This browser shows the words afterwards.`
      : l.quiet && l.text
        ? "Finished? Tap Done, or keep talking."
        : `Listening in ${language}`;
  return (
    <Dialog title="I'm listening" onClose={() => l.stop(false)}>
      <p
        aria-live="polite"
        lang={lang}
        className="min-h-28 text-[1.5rem] leading-9 whitespace-pre-wrap"
      >
        {l.text || (
          <span className="text-faint">{l.blind ? "" : "Say whatever's on your mind."}</span>
        )}
      </p>
      <div className="mt-4 flex flex-col items-center gap-4">
        <OrbitButton
          label="Done"
          state={l.busy ? "thinking" : "listening"}
          level={l.level}
          size={168}
          disabled={l.busy}
          onClick={() => l.stop(true)}
          className="dial m-1.5 size-52"
        />
        <p className="text-center text-label text-muted">{hint}</p>
        <div className="flex gap-2">
          <Button look="primary" disabled={l.busy} onClick={() => l.stop(true)}>
            Done
          </Button>
          <Button onClick={() => l.stop(false)}>Cancel</Button>
        </div>
      </div>
    </Dialog>
  );
}
