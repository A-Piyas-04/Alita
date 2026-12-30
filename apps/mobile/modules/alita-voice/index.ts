import { type NativeModule, requireOptionalNativeModule } from "expo";

type AlitaVoiceEvents = {
  /** About 40 ms from the microphone: 16 kHz PCM16 in base64, and its loudest point from 0 to 1. */
  onPiece: (piece: { sound: string; peak: number }) => void;
  onPlaying: (now: { playing: boolean }) => void;
  /** End was pressed on the notification, or a phone call took over. */
  onEnd: () => void;
  /** Someone said "Hey ALITA". */
  onCalled: () => void;
};

declare class AlitaVoice extends NativeModule<AlitaVoiceEvents> {
  /** Opens microphone and speaker. False without permission for the microphone. */
  start(): Promise<boolean>;
  stop(): void;
  mute(on: boolean): void;
  /** Queues 24 kHz PCM16 in base64. */
  play(sound: string): void;
  /** Drops everything that is queued. */
  flush(): void;
  duck(on: boolean): void;
  /** Listens for "Hey ALITA" until told otherwise. Has to begin while the app is open. */
  wake(on: boolean): Promise<boolean>;
  /** Leaves the microphone to someone else for a while. */
  yieldMicrophone(on: boolean): void;
  /** Opens an installed app by its name. The name it has, or null when there is none like it. */
  openApp(name: string): Promise<string | null>;
  /** False when the phone has no clock app that takes it. */
  setAlarm(hour: number, minute: number, label: string): Promise<boolean>;
  setTimer(seconds: number, label: string): Promise<boolean>;
  /** Whether she is what a long press on the power or home button opens. */
  isAssistant(): boolean;
  openAssistantSettings(): void;
}

/** Null where this part was not built in, such as in tests. */
export const native = requireOptionalNativeModule<AlitaVoice>("AlitaVoice");
/** The task that keeps timers running while a conversation goes on in the background. */
export const BACKGROUND = "AlitaTalking";
