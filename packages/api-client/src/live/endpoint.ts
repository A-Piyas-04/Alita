import type { VoiceMode } from "./commands";

/** Words nobody ends a sentence with. */
const GOES_ON =
  /(?:^|\s)(?:and|but|or|so|because|then|also|um+|uh+|er+|hmm+|the|a|an|to|of|for|with|my|if|when|like|which|that|i|at|on|in|by|আর|কিন্তু|মানে|তারপর|ar|kintu|mane)[,…]*$/i;
const ENDS = /[.!?।]["”’)]*$/;

/** How long to wait after the last word, in milliseconds, before it counts as finished. */
export function patience(text: string, mode: VoiceMode): number {
  const said = text.trim();
  const short = said.split(/\s+/).length <= 2;
  const base = GOES_ON.test(said) ? 2600 : ENDS.test(said) ? 800 : short ? 1000 : 1300;
  if (mode === "dump") return Math.max(4000, base * 2);
  return mode === "quick" ? Math.round(base * 0.8) : base;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];

/** Did the microphone only pick up her own voice? Loudspeakers leak, recognisers mishear a little. */
export function isEcho(heard: string, saying: string): boolean {
  const mine = words(heard);
  if (!mine.length) return true;
  const hers = words(saying);
  if (!hers.length) return false;
  let at = 0;
  let same = 0;
  for (const word of mine) {
    const found = hers.indexOf(word, at);
    // A little further on is a word she was not heard saying. Far away is a coincidence.
    if (found >= 0 && (same === 0 || found - at <= 3)) {
      same += 1;
      at = found + 1;
    }
  }
  return same / mine.length >= 0.7;
}
