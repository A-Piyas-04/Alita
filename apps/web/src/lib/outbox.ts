"use client";

import { type AgentSlug, ApiError, type ChatOut, messageOf, newId } from "@alita/api-client";
import { createStored } from "./browser";
import { calls } from "./data";

export interface Waiting {
  id: string;
  /** Which open chat it belongs to, before the server has given that chat an id. */
  thread: string;
  conversation: string | null;
  text: string;
  voice: boolean;
  harder: boolean;
  agent: AgentSlug | null;
  at: string;
  state: "sending" | "waiting" | "refused";
  problem?: string;
}

/** Messages the server hasn't confirmed yet. They survive a reload and are never sent twice. */
export const outbox = createStored<Waiting[]>("alita-outbox", []);

const patch = (id: string, change: Partial<Waiting>) =>
  outbox.write(outbox.read().map((w) => (w.id === id ? { ...w, ...change } : w)));
export const forget = (id: string) => outbox.write(outbox.read().filter((w) => w.id !== id));

export function put(message: Omit<Waiting, "id" | "at" | "state">): Waiting {
  const waiting: Waiting = {
    ...message,
    id: newId(),
    at: new Date().toISOString(),
    state: "sending",
  };
  outbox.write([...outbox.read(), waiting]);
  return waiting;
}

/** Null when it has to stay in the box for now. */
export async function deliver(message: Waiting): Promise<ChatOut | null> {
  patch(message.id, { state: "sending", problem: undefined });
  try {
    const out = await calls.send({
      client_message_id: message.id,
      conversation_id: message.conversation,
      text: message.text,
      input_mode: message.voice ? "voice" : "text",
      think_harder: message.harder,
      agent: message.agent,
    });
    forget(message.id);
    return out;
  } catch (error) {
    const refused = error instanceof ApiError && !error.offline && error.status < 500;
    patch(message.id, { state: refused ? "refused" : "waiting", problem: messageOf(error) });
    return null;
  }
}
