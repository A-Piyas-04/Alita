"use client";

import {
  DEVICE_PRIVACY,
  LIVE_PRIVACY,
  VOICE_MODES,
  type VoicePhase,
  type VoiceState,
  voiceWords,
} from "@alita/api-client";
import { Check, Mic, MicOff, PhoneOff, VolumeX } from "lucide-react";
import { useRef } from "react";
import { ShowScreen } from "./chat/attach";
import { useLeaving } from "@/lib/motion";
import { talk, useLevel, useTalk } from "@/lib/talk";
import { Orbit, type OrbitState } from "./orbit";
import { Button, IconButton, Tabs, cx } from "./ui";

const ORBIT: Record<VoicePhase, OrbitState> = {
  off: "idle",
  connecting: "reconnecting",
  listening: "listening",
  understanding: "thinking",
  working: "working",
  speaking: "speaking",
  permission: "permission",
  reconnecting: "reconnecting",
  muted: "muted",
};

const Light = ({ phase, size }: { phase: VoicePhase; size: number }) => (
  <Orbit state={ORBIT[phase]} level={useLevel()} size={size} />
);

function Controls({ voice }: { voice: VoiceState }) {
  const muted = voice.phase === "muted";
  return (
    <>
      {voice.phase === "speaking" && (
        <IconButton label="Stop talking" size="size-12" onClick={talk.hush}>
          <VolumeX size={20} aria-hidden />
        </IconButton>
      )}
      <IconButton
        label={muted ? "Turn the microphone on" : "Mute the microphone"}
        size="size-12"
        aria-pressed={muted}
        onClick={() => talk.mute(!muted)}
      >
        {muted ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
      </IconButton>
      <IconButton
        label="End the conversation"
        size="size-12"
        className="text-danger"
        onClick={talk.stop}
      >
        <PhoneOff size={20} aria-hidden />
      </IconButton>
    </>
  );
}

/** A conversation that is going on: how it stands, the words as they come, and the way out. */
export function LiveCard({ className }: { className?: string }) {
  const voice = useTalk();
  const ref = useRef<HTMLElement>(null);
  useLeaving(ref, "note-out");
  const { title, text, whose } = voiceWords(voice);
  return (
    <section
      ref={ref}
      aria-label="Talking with ALITA"
      className={cx("note float rounded-sheet p-4", className)}
    >
      <div className="flex items-center gap-3">
        <span className="dial grid size-16 shrink-0 place-items-center rounded-full">
          <Light phase={voice.phase} size={52} />
        </span>
        <p role="status" className="min-w-0 flex-1 font-medium">
          {title}
        </p>
        <div className="-mr-1 flex shrink-0">
          <Controls voice={voice} />
        </div>
      </div>
      <p
        className={cx(
          "mt-3 max-h-32 min-h-6 overflow-y-auto wrap-anywhere",
          whose === "you" ? "text-ink" : "text-muted",
        )}
      >
        <span className="sr-only">{whose === "you" ? "You: " : "ALITA: "}</span>
        {text}
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs
          label="How we talk"
          value={voice.mode}
          onChange={talk.setMode}
          options={VOICE_MODES}
        />
        <ShowScreen />
        {voice.mode === "dump" && (
          <Button small look="primary" onClick={() => void talk.finishDump()}>
            <Check size={16} aria-hidden /> That&apos;s it
          </Button>
        )}
      </div>
      <p className="mt-2 text-caption text-faint">
        {voice.engine === "device" ? DEVICE_PRIVACY : LIVE_PRIVACY}
      </p>
    </section>
  );
}

/** The same conversation, small, for when a dialog covers the page. */
export function LiveStrip() {
  const voice = useTalk();
  if (voice.phase === "off") return null;
  return (
    <div className="sticky bottom-0 z-10 flex items-center gap-2 bg-surface px-4 py-1 shadow-[inset_0_1px_0_var(--border)]">
      <Light phase={voice.phase} size={34} />
      <p className="min-w-0 flex-1 truncate text-label text-muted">{voiceWords(voice).title}</p>
      <Controls voice={voice} />
    </div>
  );
}
