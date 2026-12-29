"use client";

import { type Message, aloud, clock, messageOf, relativeDay } from "@alita/api-client";
import { Bookmark, Copy, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";
import { useMe, useTz } from "@/lib/data";
import { type Waiting, forget } from "@/lib/outbox";
import { speaker, useSpeaking } from "@/lib/voice";
import { useDialog } from "../dialogs/context";
import { useToast } from "../toast";
import { Button, IconButton, cx } from "../ui";
import { FileChips } from "./attach";
import { ResultCard } from "./card";
import { Sight } from "./sight";

const Bubble = ({ children, faded }: { children: React.ReactNode; faded?: boolean }) => (
  <div
    className={cx(
      "plate ml-auto w-fit max-w-[85%] rounded-card rounded-br-md px-4 py-2.5 whitespace-pre-wrap wrap-anywhere",
      faded && "opacity-60",
    )}
  >
    {children}
  </div>
);

export function MessageRow({
  message: m,
  said,
  again,
  answer,
  fresh,
}: {
  message: Message;
  /** What the user had said, for cards that offer to save it by hand. */
  said?: string;
  again: (m: Message) => Promise<void>;
  answer: (question: string, text: string) => void;
  /** It came while you were here. */
  fresh?: boolean;
}) {
  const tz = useTz();
  const mine = m.role === "user";
  return (
    <li className="group/message">
      <p className="sr-only">{mine ? "You said" : "ALITA said"}</p>
      {mine ? (
        <>
          <FileChips files={m.files} />
          <Bubble>{m.content}</Bubble>
        </>
      ) : (
        <div className="max-w-[92%]">
          <p className={cx("whitespace-pre-wrap wrap-anywhere", fresh && "arrive")}>{m.content}</p>
          {m.panels.length > 0 && (
            <div className={cx("mt-3 space-y-3", fresh && "arrive")}>
              {m.panels.map((p, i) => (
                <Sight key={i} panel={p} />
              ))}
            </div>
          )}
          {m.cards.length > 0 && (
            <ul className="mt-3 space-y-3" aria-label="What changed">
              {m.cards.map((c, i) => (
                <ResultCard
                  key={i}
                  card={c}
                  said={said}
                  answer={answer}
                  order={fresh ? i : undefined}
                />
              ))}
            </ul>
          )}
        </div>
      )}
      <div
        className={cx(
          "mt-1 flex min-h-8 items-center gap-0.5 text-caption text-faint",
          mine && "justify-end",
        )}
      >
        <time dateTime={m.created_at} title={relativeDay(m.created_at, tz)}>
          {clock(m.created_at, tz)}
        </time>
        <Status message={m} again={again} />
        <Tools message={m} />
      </div>
    </li>
  );
}

function Status({ message: m, again }: { message: Message; again: (m: Message) => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (m.role !== "user") return null;
  if (m.status === "queued") return <span className="ml-1">, saved for later</span>;
  if (m.status !== "failed") return null;
  return (
    <span className="ml-1 flex items-center gap-1 text-danger">
      I couldn&apos;t answer this.
      <Button
        small
        look="bare"
        busy={busy}
        onClick={() => {
          setBusy(true);
          again(m)
            .catch((error: unknown) => toast({ text: messageOf(error), bad: true }))
            .finally(() => setBusy(false));
        }}
      >
        Try again
      </Button>
    </span>
  );
}

/** Quiet until the message is hovered or focused. Always there on touch screens. */
function Tools({ message: m }: { message: Message }) {
  const toast = useToast();
  const open = useDialog();
  const me = useMe().data;
  const speaking = useSpeaking();
  const copy = () =>
    navigator.clipboard.writeText(m.content).then(
      () => toast({ text: "Copied." }),
      () => toast({ text: "Your browser didn't let me copy.", bad: true }),
    );
  return (
    <span className="flex opacity-0 transition-opacity duration-(--motion-fast) group-focus-within/message:opacity-100 group-hover/message:opacity-100 pointer-coarse:opacity-100">
      <IconButton label="Copy" size="size-8" onClick={() => void copy()}>
        <Copy size={14} aria-hidden />
      </IconButton>
      {m.role === "alita" && (
        <IconButton
          label={speaking ? "Stop reading" : "Read aloud"}
          size="size-8"
          onClick={() =>
            speaking
              ? speaker.stop()
              : speaker.say(aloud(m), me?.voice_lang ?? "en-US", me?.tts_voice)
          }
        >
          {speaking ? <VolumeX size={14} aria-hidden /> : <Volume2 size={14} aria-hidden />}
        </IconButton>
      )}
      {m.role === "user" && (
        <IconButton
          label="Remember this"
          size="size-8"
          onClick={() => open({ kind: "memory", draft: { content: m.content.slice(0, 2000) } })}
        >
          <Bookmark size={14} aria-hidden />
        </IconButton>
      )}
    </span>
  );
}

export function WaitingRow({
  message: w,
  go,
}: {
  message: Waiting;
  go: (w: Waiting) => Promise<unknown>;
}) {
  return (
    <li className="said">
      <p className="sr-only">You said</p>
      <FileChips files={w.files ?? []} loose />
      <Bubble faded={w.state !== "refused"}>{w.text}</Bubble>
      {w.state !== "sending" && (
        <div className="mt-1 flex flex-wrap items-center justify-end gap-1 text-caption">
          <span className={w.state === "refused" ? "text-danger" : "text-muted"}>
            {w.state === "refused" ? w.problem : "Saved here. I'll send it when I can."}
          </span>
          <Button small look="bare" onClick={() => void go(w)}>
            Send now
          </Button>
          <Button small look="bare" onClick={() => forget(w.id)}>
            Delete
          </Button>
        </div>
      )}
    </li>
  );
}
