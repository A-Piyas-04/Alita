"use client";

import {
  type AgentSlug,
  type Command,
  type VoiceAnswer,
  type VoicePorts,
  addressOf,
  aloud,
  inParts,
  keys,
} from "@alita/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import { threadOf } from "@/lib/ask";
import { calls, useLife, useMe } from "@/lib/data";
import { put } from "@/lib/outbox";
import { calm } from "@/lib/motion";
import { useGo } from "@/lib/go";
import { here } from "@/lib/place";
import { lend, talk, useTalk } from "@/lib/talk";
import { useDialog } from "../dialogs/context";
import { useToast } from "../toast";
import { chosen, isFresh, useDelivery } from "./thread";

const LATER = "I've written that down. The answer will be in the chat.";

/** The chat that is open, or the main one. */
const agentHere = () =>
  window.location.pathname === "/chat"
    ? (new URLSearchParams(window.location.search).get("agent") as AgentSlug | null)
    : null;

/** Whatever scrolls right now: a dialog, the conversation, or the page. */
const scroller = () =>
  document.querySelector<HTMLElement>("dialog[open]") ??
  (window.location.pathname === "/chat"
    ? document.querySelector<HTMLElement>("[role=log]")
    : null) ??
  document.scrollingElement;

/** Lets a conversation reach the chat, the screens and the dialogs, from wherever it goes on. */
export function useVoiceHands() {
  const client = useQueryClient();
  const router = useRouter();
  const push = useGo();
  const open = useDialog();
  const toast = useToast();
  const me = useMe().data;
  const people = useLife().data?.people;
  const { go } = useDelivery();

  const ask = useCallback<VoicePorts["ask"]>(
    async (text, { mode, onStep }): Promise<VoiceAnswer> => {
      const agent = agentHere();
      const thread = threadOf(agent);
      const pick = chosen.read()[thread];
      const last = pick
        ? null
        : await client
            .fetchQuery({
              queryKey: [...keys.conversations, thread],
              queryFn: () => calls.conversations(agent ?? undefined),
              staleTime: 60_000,
              retry: false,
            })
            .catch(() => null);
      const conversation = isFresh(pick)
        ? null
        : (pick ?? last?.items.find((c) => c.agent === agent)?.id ?? null);
      const where = { ...here(), voice_mode: mode };
      const said: string[] = [];
      let asksPermission = false;
      for (const part of inParts(text)) {
        const message = put({
          thread,
          conversation,
          fresh: isFresh(pick) ? pick! : null,
          text: part,
          voice: true,
          harder: false,
          agent,
          where,
        });
        const out = await go(message, { quiet: true, onStep });
        if (!out) throw new Error("It waits in the chat");
        said.push(out.reply ? aloud(out.reply) : (out.ai.message ?? LATER));
        asksPermission ||= Boolean(
          out.reply?.cards.some((c) => !c.state && c.actions.some((a) => a.kind === "review")),
        );
      }
      return { say: said.join(" "), asksPermission };
    },
    [client, go],
  );

  const command = useCallback(
    (c: Command) => {
      switch (c.do) {
        case "close":
          return open(null);
        case "back":
          open(null);
          return router.back();
        case "go":
          open(null);
          return push(addressOf(c.screen));
        case "scroll": {
          const el = scroller();
          if (!el) return;
          const behavior = calm() ? "instant" : "smooth";
          if (c.to === "top" || c.to === "bottom")
            el.scrollTo({ top: c.to === "top" ? 0 : el.scrollHeight, behavior });
          else el.scrollBy({ top: (c.to === "down" ? 0.8 : -0.8) * window.innerHeight, behavior });
        }
      }
    },
    [open, push, router],
  );

  const lang = me?.voice_lang ?? "en-US";
  const voice = me?.tts_voice ?? null;
  const live = me?.style.live ?? true;
  useEffect(
    () => lend({ lang, voice, live, names: people?.map((p) => p.name) ?? [], ask, command }),
    [lang, voice, live, people, ask, command],
  );
  // Whoever leaves the app leaves the conversation.
  useEffect(() => () => talk.stop(), []);

  const { problem } = useTalk();
  useEffect(() => {
    if (problem) toast({ text: problem, bad: true });
  }, [problem, toast]);
}
