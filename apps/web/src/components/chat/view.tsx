"use client";

import { type AgentSlug, offlineError, relativeDay } from "@alita/api-client";
import { Fragment, useEffect, useRef, useState } from "react";
import { useTz } from "@/lib/data";
import { composer, focusComposer } from "@/lib/ask";
import { calm } from "@/lib/motion";
import { useTalk } from "@/lib/talk";
import { LiveCard } from "../live";
import { Trouble } from "../show";
import { Button, Loading } from "../ui";
import { Composer } from "./composer";
import { MessageRow, WaitingRow } from "./message";
import { ThinkingRow } from "./thinking";
import { type Thread, useThread } from "./thread";

const STARTERS = ["Here's what's on my plate today: ", "I couldn't finish ", "Help me decide "];

/** The same conversation everywhere: a page on small screens, a panel beside the rest on wide ones. */
export function ChatView({
  agent,
  header,
  big,
}: {
  agent: AgentSlug | null;
  header: (thread: Thread) => React.ReactNode;
  big?: boolean;
}) {
  const thread = useThread(agent);
  const { messages, waiting, history, thinking } = thread;
  const talking = useTalk().phase !== "off";
  const tz = useTz();
  const scroller = useRef<HTMLDivElement>(null);
  const last = [waiting.at(-1)?.id ?? messages.at(-1)?.id, thinking?.id].join();
  const [opened] = useState(() => Date.now());
  const settled = useRef<string | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // Opening a conversation starts at its end. After that, new words are followed.
    const follow = settled.current === thread.conversation && !calm();
    settled.current = thread.conversation;
    el.scrollTo({ top: el.scrollHeight, behavior: follow ? "smooth" : "instant" });
  }, [last, thread.conversation]);

  // What grows at the end, like the team that is asked, stays in sight for whoever was there.
  const lines = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const [el, list] = [scroller.current, lines.current];
    if (!el || !list) return;
    let height = list.offsetHeight;
    const watch = new ResizeObserver(() => {
      const grown = list.offsetHeight - height;
      height = list.offsetHeight;
      const below = el.scrollHeight - el.clientHeight - el.scrollTop;
      if (grown > 0 && below > 0 && below <= grown + 48)
        el.scrollTo({ top: el.scrollHeight, behavior: calm() ? "instant" : "smooth" });
    });
    watch.observe(list);
    return () => watch.disconnect();
  }, []);

  const start = (text: string) => {
    composer.write({ ...composer.read(), [thread.thread]: text });
    focusComposer();
  };
  const empty = !thread.loading && !thread.trouble && !messages.length && !waiting.length;
  return (
    <div className="engraved relative flex h-full min-h-0 flex-col">
      {header(thread)}
      <div
        ref={scroller}
        // Reachable by keyboard, so it can be scrolled without a mouse.
        tabIndex={0}
        role="log"
        aria-label="Conversation"
        className="min-h-0 flex-1 overflow-y-auto px-5 focus-visible:-outline-offset-2"
      >
        {thread.loading && <Loading label="Loading the conversation" />}
        {thread.trouble && (
          <Trouble
            error={thread.trouble.error ?? offlineError()}
            retry={() => void thread.trouble!.refetch()}
          />
        )}
        {empty && (
          <div className="arrive flex h-full flex-col justify-center py-8">
            <p className="font-display text-title font-semibold">
              Tell me what&apos;s on your plate.
            </p>
            <p className="mt-2 max-w-prose text-muted">
              Say it the way it comes out. I&apos;ll sort it into your day.
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <li key={s}>
                  <Button small onClick={() => start(s)}>
                    {s.trim().replace(/:$/, "")}…
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {history.hasNextPage && (
          <div className="py-3 text-center">
            <Button
              small
              look="bare"
              busy={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              Show earlier messages
            </Button>
          </div>
        )}
        <ol ref={lines} className="space-y-3 py-4">
          {messages.map((m, i) => {
            const day = relativeDay(m.created_at, tz);
            const newDay = i === 0 || relativeDay(messages[i - 1]!.created_at, tz) !== day;
            return (
              <Fragment key={m.id}>
                {newDay && <li className="pt-2 pb-1 text-center text-caption text-faint">{day}</li>}
                <MessageRow
                  message={m}
                  said={messages.find((x) => x.id === m.reply_to)?.content}
                  again={thread.again}
                  answer={(question, text) => thread.send(text, { answering: question })}
                  fresh={Date.parse(m.created_at) > opened}
                />
              </Fragment>
            );
          })}
          {waiting.map((w) => (
            <WaitingRow key={w.id} message={w} go={thread.go} />
          ))}
          {thinking && <ThinkingRow key={thinking.id} thinking={thinking} />}
        </ol>
      </div>
      <div className="px-4 pt-2 pb-4">
        {talking ? <LiveCard /> : <Composer thread={thread} big={big} />}
      </div>
    </div>
  );
}
