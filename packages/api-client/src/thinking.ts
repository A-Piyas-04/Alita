import type { Waiting } from "./outbox";
import type { Message } from "./types";

/** An answer that is on its way. */
export interface Thinking {
  id: string;
  since: string;
  harder: boolean;
}

/** What she is answering now. The box knows more than the server's copy, so it goes first. */
export function thinkingAbout(box: readonly Waiting[], last?: Message): Thinking | null {
  const sent = box.find((w) => w.state === "sending");
  if (sent) return { id: sent.id, since: sent.since ?? sent.at, harder: sent.harder };
  if (last?.status !== "processing") return null;
  return { id: last.client_message_id ?? last.id, since: last.created_at, harder: false };
}

/** Only what is certain: that she's working, and whether that's normal. */
export function thinkingWords(harder: boolean, seconds: number): { doing: string; more?: string } {
  if (seconds >= 45)
    return {
      doing: "Still working on it",
      more: "You can do something else. The answer will be here.",
    };
  if (harder)
    return { doing: "Thinking hard about this one", more: "This can take up to a minute." };
  if (seconds >= 12) return { doing: "Still thinking", more: "This one takes longer than usual." };
  return { doing: "Thinking" };
}
