/** What a device's hearing looks like to the rest of the app, however it works inside. */
export interface EarEvents {
  /** Everything heard since `start`. `settled` when no word of it will change any more. */
  onText: (text: string, settled: boolean) => void;
  /** Loudness from 0 to 1. */
  onLevel: (level: number) => void;
  /** How many recorded pieces are still being written down. */
  onWriting?: (pieces: number) => void;
  /** It stopped by itself. What was heard until then has been told through `onText`. */
  onProblem: (problem: string) => void;
}
export interface EarRun {
  /** Listens no more, and gives back everything that was heard. */
  stop: () => Promise<string>;
  cancel: () => void;
}
export interface Ear {
  /** Can't show words while they are spoken. */
  blind: boolean;
  start: (
    options: { lang: string; names?: readonly string[] },
    events: EarEvents,
  ) => Promise<EarRun | null>;
}

/** Words said but not sent yet. Kept on the device until they are, whatever happens to the app. */
export interface VoiceDraft {
  text: string;
  at: string;
}

/** Puts the last heard piece after what came before it, whatever the recogniser repeats. */
export function joined(before: string, next: string): string {
  const [a, b] = [before.trim(), next.trim()];
  if (!a || !b) return a || b;
  // Some recognisers start a new result with the end of the last one.
  if (b.toLowerCase().startsWith(a.toLowerCase())) return b;
  return `${a} ${b}`;
}
