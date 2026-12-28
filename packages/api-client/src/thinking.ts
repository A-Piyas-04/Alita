import type { Waiting } from "./outbox";
import type { AgentRun, AgentSlug, Message } from "./types";
import { AGENTS } from "./words";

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

/** A specialist who looked at this, and whether they're back. */
export interface Specialist {
  slug: string;
  name: string;
  done: boolean;
}
/** Who has been asked so far. The server only knows who is thinking right now. */
export function teamNow(seen: readonly Specialist[], working: readonly AgentRun[]): Specialist[] {
  const busy = new Set(working.map((r) => r.agent));
  const known = new Set(seen.map((s) => s.slug));
  const all = [
    ...seen.map((s) => ({ ...s, done: !busy.has(s.slug) })),
    ...[...busy]
      .filter((slug) => !known.has(slug))
      .map((slug) => ({ slug, name: AGENTS[slug as AgentSlug] ?? slug, done: false })),
  ];
  const same = all.length === seen.length && all.every((s, i) => s.done === seen[i]!.done);
  return same ? (seen as Specialist[]) : all;
}

/** Only what is certain: who is working, and whether that's normal. */
export function thinkingWords(
  harder: boolean,
  seconds: number,
  team: readonly Specialist[] = [],
): { doing: string; more?: string } {
  if (seconds >= 45)
    return {
      doing: "Still working on it",
      more: "You can do something else. The answer will be here.",
    };
  if (team.some((s) => !s.done)) return { doing: "Asking my team" };
  if (team.length) return { doing: "Weighing what they said" };
  if (harder)
    return { doing: "Thinking hard about this one", more: "This can take up to a minute." };
  if (seconds >= 12) return { doing: "Still thinking", more: "This one takes longer than usual." };
  return { doing: "Thinking" };
}
