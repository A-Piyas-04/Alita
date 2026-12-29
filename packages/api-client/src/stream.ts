import { ApiError, offlineError } from "./client";
import type { Send } from "./outbox";
import type { components } from "./schema";
import type { ChatIn, ChatOut } from "./types";

type Event = components["schemas"]["ChatEvent"];

export interface StreamOptions {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  onSignedOut?: () => void;
  /** One that can hand out a body bit by bit. Not every device's own can. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

/** Whole events out of a stream that arrives in arbitrary bits. */
export function eventReader(onEvent: (event: Event) => void) {
  let rest = "";
  return (text: string) => {
    rest += text;
    const blocks = rest.split("\n\n");
    rest = blocks.pop() ?? "";
    for (const block of blocks)
      if (block.startsWith("data: ")) onEvent(JSON.parse(block.slice(6)) as Event);
  };
}

/**
 * Sends a message and tells each step while she works on it. When the line breaks on the way, the
 * same message can be sent again: the server knows it, and gives the answer instead of a second one.
 */
export function createStream({
  baseUrl,
  getToken,
  onSignedOut,
  fetch: custom,
}: StreamOptions): Send {
  const address = `${baseUrl.replace(/\/+$/, "")}/v1/chat/stream`;
  return async (body, onStep) => {
    const token = await getToken();
    let response: Response;
    try {
      response = await (custom ?? fetch)(address, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify(body),
      });
    } catch {
      throw offlineError();
    }
    if (response.status === 401) onSignedOut?.();
    if (!response.ok || !response.body) {
      const said = (await response.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      throw new ApiError(
        said?.error?.code ?? "internal",
        said?.error?.message ?? "Something went wrong on my side. Try again in a moment.",
        response.status,
      );
    }
    let done: ChatOut | null = null;
    let trouble: Event["error"] = null;
    const read = eventReader((event) => {
      if (event.step) onStep(event.step);
      done = event.done ?? done;
      trouble = event.error ?? trouble;
    });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done: ended } = await reader.read();
        if (ended) break;
        read(decoder.decode(value, { stream: true }));
      }
    } catch {
      if (!done) throw offlineError();
    }
    if (trouble)
      throw new ApiError(
        (trouble as { code: string }).code,
        (trouble as { message: string }).message,
        500,
      );
    if (!done) throw offlineError();
    return done;
  };
}

/**
 * The stream first. Something on the way may not let one through, so when it breaks the message goes
 * the plain way at once. The server knows it by its id and won't take it twice.
 */
export const streamOrSend =
  (stream: Send, send: (body: ChatIn) => Promise<ChatOut>): Send =>
  (body, onStep) =>
    stream(body, onStep).catch((error: unknown) => {
      if (error instanceof ApiError && error.code === "offline") return send(body);
      throw error;
    });
