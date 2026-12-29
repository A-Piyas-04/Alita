import type { VoiceMode } from "./commands";

/** What an engine tells the session. */
export interface EngineEvents {
  /** The sentence so far. */
  onHeard: (text: string) => void;
  /** A finished sentence. Resolves with what to say back, which may be nothing. */
  onTurn: (text: string) => Promise<string>;
  /** The words she is saying, as far as they are known. */
  onSaying: (text: string) => void;
  onSpeaking: (speaking: boolean) => void;
  /** They talked over her. */
  onInterrupted: () => void;
  onLevel: (level: number) => void;
  onReconnecting: (reconnecting: boolean) => void;
  /** It can't go on. The session tries the next engine. */
  onFailed: (problem: string) => void;
}
export interface EngineRun {
  /** Says something nobody asked for just now. */
  say: (text: string) => void;
  /** Silence, now. It keeps listening. */
  hush: () => void;
  /** They are done talking. Resolves once what was still being heard has been handed over. */
  settle: () => Promise<void>;
  mute: (muted: boolean) => void;
  setMode: (mode: VoiceMode) => void;
  stop: () => void;
}
/** One way to hold a conversation. `null` or a throw: not on this device, not now. */
export interface VoiceEngine {
  name: "live" | "device";
  open: (mode: VoiceMode, events: EngineEvents) => Promise<EngineRun | null>;
}
/** The microphone isn't allowed. No other engine can help with that. */
export class NoMicrophone extends Error {}
