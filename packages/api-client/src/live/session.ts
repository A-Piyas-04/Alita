import type { ChatStep } from "../types";
import { type Command, type VoiceMode, commandOf } from "./commands";
import { type EngineEvents, type EngineRun, NoMicrophone, type VoiceEngine } from "./engine";

/** Each of these is something that is really going on. */
export type VoicePhase =
  | "off"
  | "connecting"
  | "listening"
  | "understanding"
  | "working"
  | "speaking"
  | "permission"
  | "reconnecting"
  | "muted";

export interface VoiceState {
  phase: VoicePhase;
  mode: VoiceMode;
  engine: VoiceEngine["name"] | null;
  /** What they are saying. In a brain dump, everything so far. */
  heard: string;
  /** What she is saying, or said last. */
  saying: string;
  step: ChatStep | null;
  problem: string | null;
}
export interface VoiceAnswer {
  say: string;
  /** Something in it waits for their OK. */
  asksPermission?: boolean;
}
export interface VoicePorts {
  /** Best first. */
  engines: readonly VoiceEngine[];
  ask: (
    text: string,
    options: { mode: VoiceMode; onStep: (step: ChatStep) => void },
  ) => Promise<VoiceAnswer>;
  /** Does it on this device. Returns what to say, or nothing. */
  command: (command: Command) => string | void;
  /** Keeps what was said in a brain dump until it is sent. */
  keep: (text: string) => void;
  onLevel?: (level: number) => void;
}

/** A conversation nobody takes part in ends by itself. */
const IDLE = 4 * 60_000;
const OFF: VoiceState = {
  phase: "off",
  mode: "live",
  engine: null,
  heard: "",
  saying: "",
  step: null,
  problem: null,
};
export const NO_CONVERSATION =
  "I can't hold a conversation on this device right now. Dictating and typing work.";
const TROUBLE = "I couldn't get that through. It's in the chat, and I'll answer it there.";

/** One conversation at a time, whoever does the hearing and speaking. */
export function createVoiceSession(ports: VoicePorts) {
  let state = OFF;
  const listeners = new Set<() => void>();
  const set = (change: Partial<VoiceState>) => {
    state = { ...state, ...change };
    for (const l of listeners) l();
  };

  let run: EngineRun | null = null;
  let life = 0; // which conversation this is, so a late answer can't disturb the next one
  let turn = 0;
  let asking = 0;
  let speaking = false;
  let permission = false;
  let reconnecting = false;
  let muted = false;
  let lastSaid = "";
  let dump = "";
  let finishAfter = false; // a quick command ends once its answer has been said
  let idle: ReturnType<typeof setTimeout> | undefined;

  /** The phase follows from what is true. Nobody sets it by hand. */
  const show = (change: Partial<VoiceState> = {}) => {
    if (state.phase === "off") return;
    const phase: VoicePhase = reconnecting
      ? "reconnecting"
      : speaking
        ? "speaking"
        : asking > 0
          ? state.step || change.step
            ? "working"
            : "understanding"
          : muted
            ? "muted"
            : permission
              ? "permission"
              : "listening";
    set({ ...change, phase });
  };
  const stir = () => {
    clearTimeout(idle);
    idle = setTimeout(stop, IDLE);
  };
  const said = (text: string) => {
    if (text) lastSaid = text;
    return text;
  };

  function obey(command: Command): string {
    switch (command.do) {
      case "stop":
        run?.hush();
        return "";
      case "end":
        setTimeout(stop, 0);
        return "";
      case "mute":
        mute(true);
        return "";
      case "again":
        return lastSaid;
      case "mode":
        setMode(command.mode);
        return command.mode === "dump"
          ? "Go ahead. Say everything, I won't interrupt. Say “that's it” when you're done."
          : "";
      default:
        return ports.command(command) ?? "";
    }
  }

  async function hear(text: string): Promise<string> {
    const clean = text.trim();
    stir();
    if (!clean) return "";
    const command = commandOf(clean);
    if (state.mode === "dump") {
      if (command?.do === "done") return empty();
      if (command?.do === "mode" || command?.do === "end") {
        const answer = dump ? await empty() : "";
        return obey(command) || answer;
      }
      dump = dump ? `${dump} ${clean}` : clean;
      ports.keep(dump);
      show({ heard: dump });
      return "";
    }
    if (command && command.do !== "done") {
      turn += 1; // whatever is still being answered isn't wanted aloud any more
      permission = false;
      show({ heard: "" });
      return said(obey(command));
    }
    return ask(clean);
  }

  /** The dump is over: all of it goes in one piece. */
  async function empty(): Promise<string> {
    const all = dump;
    dump = "";
    if (!all) {
      setMode("live");
      return "All right.";
    }
    const answer = await ask(all);
    ports.keep("");
    setMode("live");
    return answer;
  }

  async function ask(text: string): Promise<string> {
    const mine = (turn += 1);
    const during = life;
    asking += 1;
    permission = false;
    show({ heard: text, step: null });
    try {
      const answer = await ports.ask(text, {
        mode: state.mode,
        onStep: (step) => during === life && mine === turn && show({ step }),
      });
      if (during !== life) return "";
      if (mine !== turn) return ""; // they went on talking; it is in the chat
      permission = Boolean(answer.asksPermission);
      finishAfter = state.mode === "quick" && !permission && !/\?["”’)]*\s*$/.test(answer.say);
      if (finishAfter && !answer.say) setTimeout(stop, 0);
      return said(answer.say);
    } catch {
      return during === life && mine === turn ? TROUBLE : "";
    } finally {
      if (during === life) {
        asking -= 1;
        show({ step: null, heard: "" });
      }
    }
  }

  const eventsFor = (mine: number): EngineEvents => {
    const now =
      <A extends unknown[]>(then: (...args: A) => void) =>
      (...args: A) => {
        if (mine === life) then(...args);
      };
    return {
      onHeard: now((text) => {
        stir();
        show({ heard: dump ? `${dump} ${text}` : text });
      }),
      onTurn: async (text) => (mine === life ? hear(text) : ""),
      onSaying: now((text) => show({ saying: text })),
      onSpeaking: now((on) => {
        speaking = on;
        if (!on && finishAfter && asking === 0) return stop();
        show();
      }),
      onInterrupted: now(() => {
        speaking = false;
        finishAfter = false;
        show();
      }),
      onLevel: now((level) => ports.onLevel?.(level)),
      onReconnecting: now((on) => {
        reconnecting = on;
        show();
      }),
      onFailed: now((problem) => {
        run = null;
        void open(state.mode, true, problem);
      }),
    };
  };

  /** Tries each engine in turn. After a failure, only the ones behind the one that failed. */
  async function open(mode: VoiceMode, next = false, problem: string | null = null) {
    const mine = life;
    const from = next ? ports.engines.findIndex((e) => e.name === state.engine) + 1 : 0;
    speaking = reconnecting = false;
    for (const engine of ports.engines.slice(from)) {
      let opened: EngineRun | null;
      try {
        opened = await engine.open(mode, eventsFor(mine));
      } catch (error) {
        if (error instanceof NoMicrophone) return fail(error.message, mine);
        opened = null;
      }
      if (mine !== life) return opened?.stop();
      if (!opened) continue;
      run = opened;
      if (muted) run.mute(true);
      return show({ engine: engine.name });
    }
    fail(problem ?? NO_CONVERSATION, mine);
  }
  function fail(problem: string, mine: number) {
    if (mine !== life) return;
    stop();
    set({ problem });
  }

  async function start(mode: VoiceMode = "live") {
    if (state.phase !== "off") return setMode(mode);
    life += 1;
    turn = asking = 0;
    speaking = permission = reconnecting = muted = finishAfter = false;
    dump = "";
    set({ ...OFF, mode, phase: "connecting" });
    await open(mode);
    stir();
  }
  function stop() {
    if (state.phase === "off") return;
    life += 1;
    clearTimeout(idle);
    const left = dump;
    dump = "";
    run?.stop();
    run = null;
    set({ ...OFF, mode: state.mode });
    ports.onLevel?.(0);
    if (left) ports.keep(left);
  }
  function mute(on: boolean) {
    muted = on;
    run?.mute(on);
    show();
  }
  function setMode(mode: VoiceMode) {
    if (mode === state.mode) return;
    set({ mode });
    finishAfter = false;
    run?.setMode(mode);
  }

  return {
    read: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start,
    stop,
    mute,
    setMode,
    /** Finishes a brain dump by hand. */
    finishDump: async () => {
      await run?.settle();
      const answer = await empty();
      if (answer) run?.say(answer);
    },
    hush: () => {
      turn += 1;
      run?.hush();
    },
    /** Something that just happened, like an approval that went through. */
    tell: (text: string) => {
      permission = false;
      show();
      if (run && state.mode !== "dump") run.say(said(text));
    },
  };
}
export type VoiceSession = ReturnType<typeof createVoiceSession>;
