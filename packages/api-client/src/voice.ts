import type { Message } from "./types";

export interface VoiceLike {
  id: string;
  name: string;
  lang: string;
}

// Devices don't say how a voice sounds, so this goes by the names their makers use.
const LIKELY_FEMALE =
  /(aria|jenny|zira|samantha|victoria|karen|moira|tessa|veena|heera|neerja|swara|nabanita|tanishaa|google us english|female|libby|sonia|natasha|en-us-x-(sfg|tpf|iob|iog)|en-gb-x-(gba|gbc|fis)|en-in-x-(ena|enc|ahp)|bn-(bd|in)-x-(ban|bnf|bnx))/i;

const base = (lang: string) => lang.toLowerCase().split(/[-_]/)[0];

/** The user's pick if the device still has it, else the best match for the language. */
export function pickVoice<V extends VoiceLike>(
  voices: readonly V[],
  lang: string,
  chosen?: string | null,
): V | null {
  const mine = voices.find((v) => v.id === chosen);
  if (mine) return mine;
  const wanted = lang.toLowerCase().replace("_", "-");
  const exact = voices.filter((v) => v.lang.toLowerCase().replace("_", "-") === wanted);
  const close = voices.filter((v) => base(v.lang) === base(lang));
  for (const pool of [exact, close]) {
    const best = pool.find((v) => LIKELY_FEMALE.test(v.name) || LIKELY_FEMALE.test(v.id));
    if (best) return best;
  }
  return exact[0] ?? close[0] ?? null;
}

/** What gets read aloud: plain words, and her name said the way it should be. */
export const speakable = (text: string) =>
  text
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/[*_#`]/g, "")
    .replace(/\bALITA\b/g, "Aleeta");

/** Some browsers go quiet in the middle of a long text, so it is said a sentence or two at a time. */
export function inSentences(text: string, most = 180): string[] {
  const out: string[] = [];
  for (const sentence of text.match(/[^.!?।\n]+[.!?।]*[\s"”’)]*/g) ?? []) {
    const last = out.at(-1);
    if (last && last.length + sentence.length <= most) out[out.length - 1] = last + sentence;
    else out.push(sentence);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Adds what was just said to what is already in the box. Recognisers leave stray spaces. */
export const withSpoken = (before: string | undefined, said: string) =>
  [before?.trimEnd(), said.replace(/\s+/g, " ").trim()].filter(Boolean).join(" ");

export const LANGUAGES = [
  { code: "en-US", label: "English (US)" },
  { code: "en-IN", label: "English (India)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "bn-BD", label: "বাংলা (Bangla)" },
] as const;

/** What a message sounds like: her words, and what she asks on a card. The rest is for the eyes. */
export const aloud = (m: Pick<Message, "content" | "cards"> & Partial<Pick<Message, "speech">>) =>
  m.speech ??
  [m.content, ...m.cards.filter((c) => c.type === "question" && !c.state).map((c) => c.title)]
    .filter(Boolean)
    .join(" ");
