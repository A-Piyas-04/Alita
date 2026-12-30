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
import { router } from "expo-router";
import { useCallback, useEffect } from "react";
import { useDialog } from "@/components/dialogs/context";
import { back } from "@/components/page";
import { useToast } from "@/components/toast";
import { threadOf } from "./ask";
import { calls, useLife, useMe } from "./data";
import { put } from "./outbox";
import { agentHere, here } from "./place";
import { scroll } from "./scroll";
import { lend, talk, useTalk } from "./talk";
import { chosen, isFresh, useDelivery } from "./thread";

const LATER = "I've written that down. The answer will be in the chat.";

/** Lets a conversation reach the chat, the screens and the sheets, from wherever it goes on. */
export function useVoiceHands() {
  const client = useQueryClient();
  const open = useDialog();
  const toast = useToast();
  const me = useMe().data;
  const people = useLife().data?.people;
  const { go } = useDelivery();

  const ask = useCallback<VoicePorts["ask"]>(
    async (text, { mode, onStep }): Promise<VoiceAnswer> => {
      const agent = agentHere() as AgentSlug | null;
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
          where: { ...here(), voice_mode: mode },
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
          return back();
        case "go":
          open(null);
          return router.navigate(addressOf(c.screen) as "/today");
        case "scroll":
          return scroll(c.to) ? undefined : "There's nothing to scroll here.";
      }
    },
    [open],
  );

  const lang = me?.voice_lang ?? "en-US";
  const voice = me?.tts_voice ?? null;
  const live = me?.style.live ?? true;
  useEffect(
    () => lend({ lang, voice, live, names: people?.map((p) => p.name) ?? [], ask, command }),
    [lang, voice, live, people, ask, command],
  );
  // Whoever signs out ends the conversation.
  useEffect(() => () => talk.stop(), []);

  const { problem } = useTalk();
  useEffect(() => {
    if (problem) toast({ text: problem, bad: true });
  }, [problem, toast]);
}
