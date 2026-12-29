"use client";

import { type Ear, type EarEvents, joined, messageOf, newId } from "@alita/api-client";
import { calls } from "./data";
import { type Piece, dropPiece, keepPiece } from "./recordings";

interface Heard {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onaudiostart: (() => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Heard> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
type RecognitionClass = new () => Recognition;

const recognitionClass = () => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as Record<string, RecognitionClass | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const canRecord = () =>
  typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

export const NO_MICROPHONE =
  "I need the microphone for that. Allow it in the browser's address bar.";
const LOST = "I stopped hearing you. What you said so far is still here.";

/** Nothing at all from a recogniser this long after it was started means that it isn't working. */
const DEAF_AFTER = 5_000;
/** Ends that come one after the other without a word in between. */
const TOO_MANY_ENDS = 6;

/** The browser writes along while someone speaks. */
const recognising = (Speech: RecognitionClass): Ear => ({
  blind: false,
  start: async ({ lang }, events) => {
    let settled = "";
    let interim = "";
    let open = true;
    let ends = 0;
    let engine: Recognition;
    let watch: ReturnType<typeof setTimeout> | undefined;
    const said = () => joined(settled, interim);
    const settle = () => {
      settled = said();
      interim = "";
    };
    const close = () => {
      open = false;
      clearTimeout(watch);
      engine.onend = engine.onerror = engine.onresult = engine.onaudiostart = null;
    };
    const fail = (problem: string) => {
      settle();
      close();
      events.onText(settled, true);
      events.onProblem(problem);
    };
    // Runs from the moment it is started, not from its first sign of life: there may be none.
    const expect = () => {
      clearTimeout(watch);
      watch = setTimeout(() => {
        engine.onend = null;
        engine.abort();
        again();
      }, DEAF_AFTER);
    };
    const listen = () => {
      engine = new Speech();
      engine.lang = lang;
      engine.continuous = true;
      engine.interimResults = true;
      engine.onaudiostart = () => clearTimeout(watch);
      engine.onresult = (e) => {
        clearTimeout(watch);
        ends = 0;
        interim = "";
        for (let i = e.resultIndex; i < e.results.length; i += 1) {
          const part = e.results[i]!;
          if (part.isFinal) settled = joined(settled, part[0].transcript);
          else interim += part[0].transcript;
        }
        const text = said();
        events.onText(text, !interim);
        events.onLevel(0.35 + (text.length % 7) / 10);
      };
      engine.onerror = ({ error }) => {
        if (error === "no-speech" || error === "aborted") return;
        if (error === "not-allowed") return fail(NO_MICROPHONE);
        fail(LOST);
      };
      // Browsers stop listening on their own after a pause. Keep going until the user says so.
      engine.onend = again;
      expect();
      engine.start();
    };
    function again() {
      settle();
      if (!open) return;
      ends += 1;
      if (ends > TOO_MANY_ENDS) return fail(LOST);
      try {
        listen();
      } catch {
        fail(LOST);
      }
    }
    listen();
    return {
      stop: async () => {
        close();
        engine.stop();
        settle();
        return settled;
      },
      cancel: () => {
        close();
        engine.abort();
      },
    };
  },
});

/** A piece ends in a pause once it is this long, and here at the latest. */
const PIECE = 35_000;
const LONGEST_PIECE = 55_000;
const SILENCE = 0.04;
const PAUSE = 350;

/** Writes one recorded piece down. It stays on the device until that has worked. */
export async function writeDown(piece: Piece): Promise<string> {
  const { text } = await calls.transcribe(piece.sound, piece.lang);
  await dropPiece(piece.id);
  return text;
}

/** Records piece by piece, for as long as it takes, and has each piece written down meanwhile. */
const recording: Ear = {
  blind: true,
  start: async ({ lang }, events) => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      events.onProblem(NO_MICROPHONE);
      return null;
    }
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);

    const texts: string[] = [];
    const said = () => texts.reduce(joined, "");
    let writing = 0;
    let lost: string | null = null;
    let line: Promise<void> = Promise.resolve();
    const write = (sound: Blob, order: number) => {
      const piece = { id: newId(), lang, at: new Date().toISOString(), sound };
      writing += 1;
      events.onWriting?.(writing);
      const kept = keepPiece(piece);
      line = line.then(async () => {
        await kept;
        try {
          texts[order] = await writeDown(piece);
          events.onText(said(), true);
        } catch (error) {
          lost = messageOf(error);
        }
        writing -= 1;
        events.onWriting?.(writing);
      });
    };

    let recorder: MediaRecorder;
    let began = 0;
    let order = 0;
    const next = () => {
      const chunks: Blob[] = [];
      const mine = (order += 1) - 1;
      texts[mine] = "";
      recorder = new MediaRecorder(stream);
      const mime = recorder.mimeType;
      recorder.ondataavailable = (e) => void (e.data.size && chunks.push(e.data));
      recorder.onstop = () => {
        if (chunks.length) write(new Blob(chunks, { type: mime }), mine);
      };
      recorder.start();
      began = Date.now();
    };
    let quietSince = 0;
    const meter = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0) / 128;
      events.onLevel(Math.min(1, peak * 2));
      const now = Date.now();
      if (peak > SILENCE) quietSince = 0;
      else quietSince ||= now;
      const pause = quietSince > 0 && now - quietSince > PAUSE;
      if (now - began > (pause ? PIECE : LONGEST_PIECE)) {
        recorder.stop();
        next();
      }
    }, 100);
    next();
    const close = () => {
      clearInterval(meter);
      for (const track of stream.getTracks()) track.stop();
      void audio.close();
    };
    // The microphone was unplugged, or the permission taken back.
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (recorder.state === "inactive") return;
      void finish().then(() => events.onProblem(LOST));
    });
    async function finish() {
      const stopped = new Promise((done) => recorder.addEventListener("stop", done));
      if (recorder.state !== "inactive") {
        recorder.stop();
        await stopped;
      }
      close();
      await line;
      return said();
    }
    return {
      stop: async () => {
        const text = await finish();
        if (lost)
          events.onProblem(
            `${lost} I've kept the recording, so you can have it written down later.`,
          );
        return text;
      },
      cancel: () => {
        recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
        close();
      },
    };
  },
};

/** The best this browser has. A recogniser that can't reach its service gives way to recording. */
export function browserEar(): Ear | null {
  const Speech = recognitionClass();
  if (!Speech) return canRecord() ? recording : null;
  const live = recognising(Speech);
  if (!canRecord()) return live;
  return {
    blind: false,
    start: async (options, events) => {
      let run: Awaited<ReturnType<Ear["start"]>> = null;
      let before = "";
      let stopped = false;
      const second: EarEvents = {
        ...events,
        onText: (text, settled) => events.onText(joined(before, text), settled),
      };
      run = await live.start(options, {
        ...events,
        onText: (text, settled) => {
          before = text;
          events.onText(text, settled);
        },
        onProblem: (problem) => {
          if (problem !== LOST || stopped) return events.onProblem(problem);
          void recording.start(options, second).then((r) => {
            run = r;
            events.onWriting?.(0);
          });
        },
      });
      return (
        run && {
          stop: async () => {
            stopped = true;
            const text = (await run?.stop()) ?? "";
            return text.startsWith(before) ? text : joined(before, text);
          },
          cancel: () => {
            stopped = true;
            run?.cancel();
          },
        }
      );
    },
  };
}
