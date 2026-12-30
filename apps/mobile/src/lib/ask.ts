import type { AgentSlug, Recovered } from "@alita/api-client";
import { router } from "expo-router";
import { useCallback } from "react";
import { useDialog } from "@/components/dialogs/context";
import { useToast } from "@/components/toast";
import { PLAN, TRUST, calls, useAction } from "./data";
import { createStored } from "./stored";
import { talk } from "./talk";

/** Half-written messages, per thread. They survive a restart. */
export const composer = createStored<Record<string, string>>("composer", {});
export const threadOf = (agent: AgentSlug | null) => agent ?? "main";

/** Something one screen wants from the chat, which may not be on screen yet. */
function createWish() {
  const listeners = new Set<() => void>();
  let wanted = false;
  const grant = (run: () => void) => {
    if (!wanted) return;
    wanted = false;
    run();
  };
  return {
    make() {
      wanted = true;
      for (const l of listeners) l();
    },
    onMade(run: () => void) {
      const listener = () => grant(run);
      listener();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export const focusWish = createWish();

export const goTo = (agent: AgentSlug | null) =>
  router.navigate(agent ? { pathname: "/chat", params: { agent } } : "/chat");

/** A conversation, starting now. The chat shows the words as they come. */
export function startTalking() {
  goTo(null);
  void talk.start();
}

/** Brings up the chat with words ready to send. The user still presses send. */
export function ask(text: string | null, agent: AgentSlug | null = null) {
  if (text) composer.write({ ...composer.read(), [threadOf(agent)]: text });
  goTo(agent);
  focusWish.make();
}

/** Shows what ALITA found: a slot to accept, a message to approve, or just her answer. */
export function useShowRecovery() {
  const open = useDialog();
  const toast = useToast();
  return useCallback(
    (found: Pick<Recovered, "message" | "proposal" | "approval_id">) => {
      const { proposal, approval_id: approval, message } = found;
      if (proposal) open({ kind: "plan", proposal, message, approval });
      else if (approval) open({ kind: "approval", id: approval });
      else {
        open(null);
        toast({ text: message });
      }
    },
    [open, toast],
  );
}

/** "I couldn't finish it." */
export function useRecover() {
  const show = useShowRecovery();
  return useAction(
    (what: { task: string } | { promise: string }) =>
      "task" in what ? calls.recoverTask(what.task) : calls.recoverCommitment(what.promise),
    { refresh: [...PLAN, ...TRUST], onDone: show },
  );
}
