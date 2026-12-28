"use client";

import type { AgentSlug, Recovered } from "@alita/api-client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { useDialog } from "@/components/dialogs/context";
import { useToast } from "@/components/toast";
import { createStored, useWide } from "./browser";
import { PLAN, TRUST, calls, useAction } from "./data";

/** Half-written messages, per thread. They survive a reload. */
export const composer = createStored<Record<string, string>>("alita-composer", {});
export const panel = createStored("alita-panel", false);
export const threadOf = (agent: AgentSlug | null) => agent ?? "main";

const FOCUS = "alita:focus";
let wantsFocus = false;
export function focusComposer() {
  wantsFocus = true;
  requestAnimationFrame(() => window.dispatchEvent(new Event(FOCUS)));
}
/** Also answers a wish made just before the chat was on screen. */
export function onFocusAsked(focus: () => void) {
  const run = () => {
    if (wantsFocus) focus();
    wantsFocus = false;
  };
  run();
  window.addEventListener(FOCUS, run);
  return () => window.removeEventListener(FOCUS, run);
}

let wantsVoice = false;
/** True once, right after the user asked to talk from another screen. */
export function takeVoiceWish() {
  const wish = wantsVoice;
  wantsVoice = false;
  return wish;
}
export function useTalk() {
  const router = useRouter();
  return useCallback(() => {
    wantsVoice = true;
    router.push("/chat");
  }, [router]);
}

/** Brings up the chat with words ready to send. The user still presses send. */
export function useAsk() {
  const router = useRouter();
  const wide = useWide();
  const path = usePathname();
  return useCallback(
    (text: string | null, agent: AgentSlug | null = null) => {
      if (text) composer.write({ ...composer.read(), [threadOf(agent)]: text });
      if (agent) router.push(`/chat?agent=${agent}`);
      else if (!wide) router.push("/chat");
      else if (!path.startsWith("/chat")) panel.write(true);
      focusComposer();
    },
    [router, wide, path],
  );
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
