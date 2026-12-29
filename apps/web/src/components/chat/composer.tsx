"use client";

import { LANGUAGES, MESSAGE_CHARS, inParts, withSpoken } from "@alita/api-client";
import { ArrowUp, Check, Mic, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { composer, onFocusAsked } from "@/lib/ask";
import { useOnline } from "@/lib/browser";
import { useMe } from "@/lib/data";
import { talk } from "@/lib/talk";
import {
  type Listening,
  useKeptRecordings,
  useListening,
  useSpeaking,
  voiceDraft,
} from "@/lib/voice";
import { OrbitButton, type OrbitState } from "../orbit";
import { useUsage } from "../status";
import { Button, Dialog, IconButton, cx } from "../ui";
import type { Thread } from "./thread";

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
    for (const part of inParts(clean)) send(part, { voice, harder });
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
  const left = voiceDraft.useValue();
  const recordings = useKeptRecordings(heard);
  const { look } = recordings;
  // Looking again once a recording is over: a part of it may not have been written down.
  useEffect(() => {
    if (!listening.active) look();
  }, [listening.active, look]);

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
  const parts = inParts(text).length;

  return (
    <div>
      {listening.problem && (
        <p role="alert" className="mb-2 text-label text-danger">
          {listening.problem}
        </p>
      )}
      {!listening.active && left && (
        <Kept
          text={`You said “${left.text.slice(-120)}” and didn't send it.`}
          use="Bring it back"
          onUse={() => {
            voiceDraft.write(null);
            heard(left.text);
          }}
          onDrop={() => voiceDraft.write(null)}
        />
      )}
      {!listening.active && recordings.count > 0 && (
        <Kept
          text={recordings.problem ?? "I kept a recording that isn't written down yet."}
          use="Write it down"
          busy={recordings.busy}
          onUse={() => void recordings.write()}
          onDrop={() => void recordings.drop()}
        />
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
          size={big ? 50 : 46}
          onClick={() => void talk.start()}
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
          placeholder="What's on your plate?"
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
          label="Dictate"
          size="size-12"
          className="rounded-full"
          onClick={() => void listening.start()}
        >
          <Mic size={20} aria-hidden />
        </IconButton>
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
      {text.trim() && (canThinkHarder || parts > 1) && (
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
          {parts > 1 && (
            <span className="num ml-auto">
              Longer than {MESSAGE_CHARS.toLocaleString()} characters, so it goes in {parts} parts
            </span>
          )}
        </div>
      )}
      {listening.active && <ListeningSheet listening={listening} lang={lang} />}
    </div>
  );
}

/** Something that was said and is still here. */
function Kept({
  text,
  use,
  busy,
  onUse,
  onDrop,
}: {
  text: string;
  use: string;
  busy?: boolean;
  onUse: () => void;
  onDrop: () => void;
}) {
  return (
    <div role="status" className="arrive mb-2 flex flex-wrap items-center gap-2 text-label">
      <p className="min-w-40 flex-1 text-muted">{text}</p>
      <Button small busy={busy} onClick={onUse}>
        {use}
      </Button>
      <Button small look="bare" disabled={busy} onClick={onDrop}>
        Delete it
      </Button>
    </div>
  );
}

/** The live transcript, large, with one obvious way to finish. */
function ListeningSheet({
  listening: l,
  lang,
}: {
  listening: Listening & { stop: (keep?: boolean) => Promise<void> };
  lang: string;
}) {
  const language = LANGUAGES.find((x) => x.code === lang)?.label ?? lang;
  const hint = l.busy
    ? "Writing down what you said"
    : l.blind
      ? "Recording, for as long as you like. The words follow a little later."
      : l.quiet && l.text
        ? "Finished? Tap Done, or keep talking."
        : `Listening in ${language}`;
  return (
    <Dialog title="I'm listening" onClose={() => void l.stop(false)}>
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
          onClick={() => void l.stop(true)}
          className="dial m-1.5 size-52"
        />
        <p className="text-center text-label text-muted">{hint}</p>
        <div className="flex gap-2">
          <Button look="primary" disabled={l.busy} onClick={() => void l.stop(true)}>
            Done
          </Button>
          <Button onClick={() => void l.stop(false)}>Cancel</Button>
        </div>
      </div>
    </Dialog>
  );
}
