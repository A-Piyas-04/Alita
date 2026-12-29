import { ApiError, messageOf, newId } from "./client";
import type { AgentSlug, ChatIn, ChatOut, ChatStep, FileItem, Where } from "./types";

/** A file that is ready to go with a message. */
export type Attached = Pick<FileItem, "id" | "name" | "kind">;

/** A chat message the server hasn't confirmed yet. */
export interface Waiting {
  id: string;
  /** Which open chat it belongs to, before the server has given that chat an id. */
  thread: string;
  conversation: string | null;
  /** Messages for the same chat that has no id yet. The first one to arrive gives it one. */
  fresh: string | null;
  text: string;
  voice: boolean;
  harder: boolean;
  agent: AgentSlug | null;
  /** The question this answers, when one was tapped. */
  answering?: string;
  /** What was open when it was said, so "move this" means something. */
  where?: Where;
  /** What goes with it. Already with the server, so only its name travels. */
  files?: Attached[];
  at: string;
  /** When it last went out. */
  since?: string;
  state: "sending" | "waiting" | "refused";
  problem?: string;
  /** What she is doing with it right now. */
  step?: ChatStep;
}

/** Sends one message, and tells what happens to it if it can. */
export type Send = (body: ChatIn, onStep: (step: ChatStep) => void) => Promise<ChatOut>;

/** Where a device keeps something between launches. */
export interface Kept<T> {
  read: () => T;
  write: (to: T) => void;
}

// Signed out for a moment, too slow, or too many at once. All of them pass.
const PASSING = new Set([401, 408, 429]);

/** Refused for good, as opposed to not having arrived. */
export const isRefusal = (error: unknown) =>
  error instanceof ApiError &&
  error.status >= 400 &&
  error.status < 500 &&
  !PASSING.has(error.status);

/** Messages survive a restart and are never sent twice: the server knows them by their id. */
export function createOutbox(box: Kept<Waiting[]>, send: Send) {
  const patch = (id: string, change: Partial<Waiting>) =>
    box.write(box.read().map((w) => (w.id === id ? { ...w, ...change } : w)));
  const forget = (id: string) => box.write(box.read().filter((w) => w.id !== id));

  function put(message: Omit<Waiting, "id" | "at" | "state">): Waiting {
    const waiting: Waiting = {
      ...message,
      id: newId(),
      at: new Date().toISOString(),
      state: "sending",
    };
    box.write([...box.read(), waiting]);
    return waiting;
  }

  async function post({ id }: Waiting, onStep?: (step: ChatStep) => void): Promise<ChatOut | null> {
    // Read again: it may have been deleted, or its chat may have an id by now.
    const message = box.read().find((w) => w.id === id);
    if (!message) return null;
    try {
      const body: ChatIn = {
        client_message_id: id,
        conversation_id: message.conversation,
        text: message.text,
        input_mode: message.voice ? "voice" : "text",
        think_harder: message.harder,
        agent: message.agent,
        answering: message.answering,
        where: message.where,
        file_ids: message.files?.map((f) => f.id) ?? [],
        written_at: message.at,
      };
      const out = await send(body, (step) => {
        patch(id, { step });
        onStep?.(step);
      });
      forget(id);
      box.write(
        box
          .read()
          .map((w) =>
            !w.conversation && w.thread === message.thread && w.fresh === message.fresh
              ? { ...w, conversation: out.conversation_id }
              : w,
          ),
      );
      return out;
    } catch (error) {
      patch(id, { state: isRefusal(error) ? "refused" : "waiting", problem: messageOf(error) });
      return null;
    }
  }

  let line: Promise<unknown> = Promise.resolve();
  /** One at a time, in order. Null when it has to stay in the box for now. */
  function deliver(message: Waiting, onStep?: (step: ChatStep) => void): Promise<ChatOut | null> {
    patch(message.id, {
      state: "sending",
      problem: undefined,
      step: undefined,
      since: new Date().toISOString(),
    });
    const turn = line.then(() => post(message, onStep));
    line = turn;
    return turn;
  }

  /** Something that goes along after all, before it leaves. */
  const attach = (id: string, more: readonly Attached[]) =>
    box.write(
      box.read().map((w) => (w.id === id ? { ...w, files: [...(w.files ?? []), ...more] } : w)),
    );

  return { put, deliver, forget, attach };
}

/** A phone says "online" a moment before it really is, so look again soon, then now and then. */
const LOOKS = [0, 1_000, 3_000, 10_000, 30_000];

/** Runs now and keeps running until the returned function is called. Never twice at once. */
export function keepLooking(run: () => Promise<unknown>): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  const next = (i: number) => {
    timer = setTimeout(async () => {
      await run().catch(() => undefined);
      if (!stopped) next(Math.min(i + 1, LOOKS.length - 1));
    }, LOOKS[i]);
  };
  next(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
