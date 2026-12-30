"use client";

import {
  type AgentSlug,
  type Attached,
  type ChatOut,
  type ChatStep,
  type Message,
  aloud,
  keepLooking,
  keys,
  newId,
  thinkingAbout,
} from "@alita/api-client";
import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { panel, threadOf } from "@/lib/ask";
import { createStored, useOnline, useWide } from "@/lib/browser";
import { calls, useMe } from "@/lib/data";
import { type Waiting, attach, deliver, outbox, put } from "@/lib/outbox";
import { useGo } from "@/lib/go";
import { follow, here } from "@/lib/place";
import { sight } from "@/lib/sight";
import { talk } from "@/lib/talk";
import { speaker } from "@/lib/voice";
import { useDialog } from "../dialogs/context";

/** Which conversation each thread shows. `new:…` is one the server hasn't seen yet. */
export const chosen = createStored<Record<string, string>>("alita-thread", {});
const FRESH = "new:";
export const isFresh = (pick: string | undefined) => Boolean(pick?.startsWith(FRESH));

interface SendOptions {
  voice?: boolean;
  harder?: boolean;
  /** The question this answers. */
  answering?: string;
  files?: Attached[];
}
type Page = { items: Message[]; next_cursor?: string | null };
type Pages = InfiniteData<Page, string | undefined>;

interface Landing {
  thread: string;
  /** Somebody else says it aloud. */
  quiet?: boolean;
}

/** Sends what's in the box, puts the answer straight into the open chat, and follows her lead. */
export function useDelivery() {
  const client = useQueryClient();
  const push = useGo();
  const open = useDialog();
  const wide = useWide();
  const me = useMe().data;
  const land = useCallback(
    (out: ChatOut, { thread, quiet }: Landing) => {
      const fresh = out.reply ? [out.user_message, out.reply] : [out.user_message];
      const key = [...keys.messages, out.conversation_id];
      client.setQueryData<Pages>(key, (old) => {
        if (!old) return { pages: [{ items: fresh, next_cursor: null }], pageParams: [undefined] };
        const ids = new Set(fresh.map((m) => m.id));
        const [first, ...rest] = old.pages as [Page, ...Page[]];
        const items = [...first.items.filter((m) => !ids.has(m.id)), ...fresh];
        return { ...old, pages: [{ ...first, items }, ...rest] };
      });
      if (chosen.read()[thread] !== out.conversation_id)
        chosen.write({ ...chosen.read(), [thread]: out.conversation_id });
      void client.invalidateQueries({ queryKey: keys.conversations });
      // Whatever she did shows up everywhere, even if the live connection is down.
      if (out.reply?.cards.length)
        void client.invalidateQueries({
          predicate: (q) => !["messages", "conversations", "me"].includes(String(q.queryKey[0])),
        });
      void client.invalidateQueries({ queryKey: keys.usage });
      if (me?.tts_enabled && out.reply && !quiet && talk.read().phase === "off")
        void speaker.say(aloud(out.reply), me.voice_lang, me.tts_voice);
      const leaves = out.ui.some((a) => a.type === "navigate" && a.screen !== "chat");
      // The conversation comes along when she takes them somewhere else.
      if (leaves && wide && window.location.pathname === "/chat") panel.write(true);
      follow(out.ui, push, open);
    },
    [client, me, open, push, wide],
  );
  const go = useCallback(
    async (
      message: Waiting,
      { quiet, onStep }: { quiet?: boolean; onStep?: (step: ChatStep) => void } = {},
    ) => {
      // One look at what they show her, taken now. A message that waited doesn't get a later one.
      if (sight.read().source && !message.since) {
        const seen = await sight.look();
        if (seen) attach(message.id, [seen]);
      }
      const out = await deliver(message, (step) => {
        // She may be looking for something on this very device.
        if (step.step === "using") void client.invalidateQueries({ queryKey: keys.actions });
        onStep?.(step);
      });
      if (out) land(out, { thread: message.thread, quiet });
      return out;
    },
    [client, land],
  );
  return { go, land };
}

/** Answers something she asked, from any screen. It lands in the conversation she asked it in. */
export function useAnswer() {
  const thread = threadOf(null);
  const { go } = useDelivery();
  return useCallback(
    (question: string, text: string) => {
      speaker.stop();
      void go(
        put({
          thread,
          conversation: null,
          fresh: null,
          text,
          voice: false,
          harder: false,
          agent: null,
          answering: question,
          where: here(),
        }),
      );
    },
    [go, thread],
  );
}

export function useThread(agent: AgentSlug | null) {
  const online = useOnline();
  const thread = threadOf(agent);
  const { go, land } = useDelivery();
  const list = useQuery({
    queryKey: [...keys.conversations, thread],
    queryFn: () => calls.conversations(agent ?? undefined),
  });
  const mine = list.data?.items.filter((c) => c.agent === agent) ?? [];
  const pick = chosen.useValue()[thread];
  const fresh = isFresh(pick) ? pick! : null;
  const conversation = fresh ? null : (pick ?? mine[0]?.id ?? null);

  const history = useInfiniteQuery({
    queryKey: [...keys.messages, conversation],
    queryFn: ({ pageParam }) => calls.messages(conversation!, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: Boolean(conversation),
  });
  const messages = [...(history.data?.pages ?? [])].reverse().flatMap((p) => p.items);
  const known = new Set(messages.map((m) => m.client_message_id));
  const box = outbox.useValue().filter((w) => w.thread === thread);
  const waiting = box.filter((w) => !known.has(w.id));

  const choose = useCallback(
    (id: string | null) => chosen.write({ ...chosen.read(), [thread]: id ?? `${FRESH}${newId()}` }),
    [thread],
  );

  const send = useCallback(
    (text: string, { voice = false, harder = false, answering, files }: SendOptions = {}) => {
      speaker.stop();
      void go(
        put({
          thread,
          conversation,
          fresh,
          text,
          voice,
          harder,
          agent,
          answering,
          files,
          where: here(),
        }),
      );
    },
    [go, thread, conversation, fresh, agent],
  );
  /** A message that broke on the server's side. The same id, so it can't be answered twice. */
  const again = useCallback(
    async (m: Message) => {
      const out = await calls.send({
        client_message_id: m.client_message_id!,
        conversation_id: m.conversation_id,
        text: m.content,
        input_mode: m.input_mode === "voice" ? "voice" : "text",
        agent,
        think_harder: false,
        where: here(),
        file_ids: m.files.map((f) => f.id),
      });
      land(out, { thread });
    },
    [agent, land, thread],
  );

  // Back online, or back from a reload: deliver what's still here, in order.
  const [started] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (!online) return;
    const flush = async () => {
      for (const w of outbox.read()) {
        const stuck = w.state === "sending" && w.at < started;
        if (w.thread === thread && (w.state === "waiting" || stuck)) await go(w);
      }
    };
    return keepLooking(flush);
  }, [online, go, thread, started]);

  const stuck = (q: { data: unknown; isError: boolean; fetchStatus: string }) =>
    q.data === undefined && (q.isError || q.fetchStatus === "paused");
  return {
    thread,
    conversation,
    conversations: mine,
    history,
    messages,
    waiting,
    loading:
      (list.isPending && list.fetchStatus !== "paused") ||
      (Boolean(conversation) && history.isPending && history.fetchStatus !== "paused"),
    trouble: conversation ? (stuck(history) ? history : null) : stuck(list) ? list : null,
    thinking: online ? thinkingAbout(box, messages.at(-1)) : null,
    send,
    again,
    go,
    choose,
  };
}
export type Thread = ReturnType<typeof useThread>;
