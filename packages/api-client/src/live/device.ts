import type { Ear, EarRun } from "../ear";
import type { VoiceMode } from "./commands";
import { commandOf } from "./commands";
import { isEcho, patience } from "./endpoint";
import type { EngineEvents, EngineRun, VoiceEngine } from "./engine";

/** The device's own voice. */
export interface Mouth {
  /** Resolves when it has been said, or was stopped. */
  speak: (text: string) => Promise<void>;
  stop: () => void;
}

/** She says one of these when the answer takes longer than a moment. */
const ONE_MOMENT = ["One moment.", "Let me look.", "Give me a second."];
const MOMENT = 1_400;

/**
 * A conversation with what the device already has: its recogniser and its voice. Free, and there
 * without the live model. It decides for itself when a sentence is over.
 */
export function deviceEngine(
  ear: () => Ear | null,
  mouth: Mouth,
  options: () => { lang: string; names?: readonly string[] },
): VoiceEngine {
  return {
    name: "device",
    open: async (mode, events) => {
      const hearing = ear();
      // Without words while they are spoken there is no telling when a sentence ends.
      if (!hearing || hearing.blind) return null;
      const talk = conversation(hearing, mouth, options, events, mode);
      return (await talk.begin()) ? talk.run : null;
    },
  };
}

function conversation(
  ear: Ear,
  mouth: Mouth,
  options: () => { lang: string; names?: readonly string[] },
  events: EngineEvents,
  first: VoiceMode,
) {
  let mode = first;
  let hearing: EarRun | null = null;
  let over = false;
  let muted = false;
  let heard = "";
  let saying = "";
  let turn = 0;
  let moments = 0;
  let pause: ReturnType<typeof setTimeout> | undefined;

  async function speak(text: string) {
    if (!text || over) return;
    saying = text;
    events.onSaying(text);
    events.onSpeaking(true);
    await mouth.speak(text);
    if (saying !== text || over) return;
    saying = "";
    events.onSpeaking(false);
  }
  function hush() {
    if (!saying) return;
    saying = "";
    mouth.stop();
    events.onInterrupted();
  }

  async function finished() {
    clearTimeout(pause);
    const text = heard.trim();
    heard = "";
    if (!text || over) return;
    const mine = (turn += 1);
    // A fresh start for the next sentence. The recogniser keeps everything it ever heard.
    const last = hearing;
    hearing = null;
    last?.cancel();
    void listen();
    const waiting = setTimeout(() => {
      if (mine === turn && mode !== "dump")
        void speak(ONE_MOMENT[(moments += 1) % ONE_MOMENT.length]!);
    }, MOMENT);
    const answer = await events.onTurn(text);
    clearTimeout(waiting);
    if (mine === turn) await speak(answer);
  }

  async function listen(): Promise<boolean> {
    if (over || muted || hearing) return true;
    const mine = (hearing = await ear.start(options(), {
      onText: (text) => {
        if (over || muted) return;
        if (saying) {
          if (isEcho(text, saying)) return;
          // One stray word isn't an interruption, unless it is an order.
          if (text.trim().split(/\s+/).length < 2 && !commandOf(text)) return;
          hush();
        }
        heard = text;
        events.onHeard(text);
        clearTimeout(pause);
        pause = setTimeout(() => void finished(), patience(text, mode));
      },
      onLevel: events.onLevel,
      onProblem: (problem) => {
        if (over || (hearing && hearing !== mine)) return;
        clearTimeout(pause);
        if (heard.trim()) void finished();
        over = true;
        events.onFailed(problem);
      },
    }));
    if (over || muted) hearing?.cancel();
    return hearing !== null;
  }

  const run: EngineRun = {
    say: (text) => void speak(text),
    hush,
    // Up to where it is handed over, this runs at once.
    settle: async () => void finished(),
    mute: (on) => {
      muted = on;
      clearTimeout(pause);
      if (on) {
        hearing?.cancel();
        hearing = null;
        heard = "";
      } else void listen();
    },
    setMode: (next) => {
      mode = next;
    },
    stop: () => {
      over = true;
      clearTimeout(pause);
      hearing?.cancel();
      hearing = null;
      mouth.stop();
    },
  };
  return { run, begin: listen };
}
