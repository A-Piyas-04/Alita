/** The most one message holds, like `MESSAGE_CHARS` on the server. Longer ones go in parts. */
export const MESSAGE_CHARS = 20_000;

/** Where a thought ends, best first: a paragraph, a line, a sentence, a word. */
const ENDS = [/\n\s*\n/g, /\n/g, /[.!?।]\s/g, /\s/g];

function lastEnd(room: string, end: RegExp): number {
  let at = 0;
  for (const found of room.matchAll(end)) at = found.index + found[0].length;
  return at;
}

/** Nothing that was said gets cut: what is too long becomes several messages, split where a
 *  thought ends. */
export function inParts(text: string, most = MESSAGE_CHARS): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > most) {
    const room = rest.slice(0, most);
    // A break near the start would make a crumb and leave most of it for later.
    const cut = ENDS.map((end) => lastEnd(room, end)).find((at) => at > most / 2) ?? most;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return rest ? [...parts, rest] : parts;
}
