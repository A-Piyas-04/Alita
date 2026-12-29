"use client";

import { type LiveSound, type LiveSpeaker, NoMicrophone } from "@alita/api-client";
import { NO_MICROPHONE } from "./ear";

const toBase64 = (buffer: ArrayBuffer) => {
  let text = "";
  for (const byte of new Uint8Array(buffer)) text += String.fromCharCode(byte);
  return btoa(text);
};
/** 16-bit little-endian samples as the numbers a sound card wants. */
const toSamples = (sound: string) => {
  const text = atob(sound);
  const samples = new Float32Array(text.length >> 1);
  for (let i = 0; i < samples.length; i += 1) {
    const value = text.charCodeAt(i * 2) | (text.charCodeAt(i * 2 + 1) << 8);
    samples[i] = (value >= 0x8000 ? value - 0x10000 : value) / 0x8000;
  }
  return samples;
};

const RATE = 24_000;
/** A head start for the first piece, so the second is there when it ends. */
const AHEAD = 0.06;
/** A gap this short between two pieces isn't the end. */
const PAUSE = 250;
const SOFT = 0.15;

let output: { audio: AudioContext; volume: GainNode } | null = null;
/** One for the whole page. A browser only lets it make a sound after somebody pressed something. */
function speakers() {
  if (!output) {
    const audio = new AudioContext();
    const volume = audio.createGain();
    volume.connect(audio.destination);
    output = { audio, volume };
  }
  if (output.audio.state === "suspended") void output.audio.resume();
  return output;
}

function createSpeaker(): LiveSpeaker {
  const waiting = new Set<AudioBufferSourceNode>();
  let next = 0;
  let playing = false;
  let listener: (playing: boolean) => void = () => undefined;
  let ending: ReturnType<typeof setTimeout> | undefined;
  const set = (on: boolean) => {
    clearTimeout(ending);
    if (playing === on) return;
    playing = on;
    listener(on);
  };
  return {
    play: (sound) => {
      const { audio, volume } = speakers();
      const samples = toSamples(sound);
      if (!samples.length) return;
      const piece = audio.createBuffer(1, samples.length, RATE);
      piece.copyToChannel(samples, 0);
      const source = audio.createBufferSource();
      source.buffer = piece;
      source.connect(volume);
      next = Math.max(next, audio.currentTime + AHEAD);
      source.start(next);
      next += piece.duration;
      waiting.add(source);
      source.onended = () => {
        waiting.delete(source);
        if (!waiting.size) ending = setTimeout(() => set(false), PAUSE);
      };
      set(true);
    },
    stop: () => {
      for (const source of waiting) {
        source.onended = null;
        source.stop();
      }
      waiting.clear();
      next = 0;
      set(false);
    },
    duck: (on) => {
      if (!output) return;
      const { audio, volume } = output;
      volume.gain.setTargetAtTime(on ? SOFT : 1, audio.currentTime, 0.03);
    },
    onPlaying: (to) => {
      listener = to;
    },
  };
}

/** What the browser needs for a live conversation. Null when it is too old for it. */
export function browserSound(): LiveSound | null {
  if (typeof window === "undefined" || typeof AudioWorkletNode === "undefined") return null;
  if (!navigator.mediaDevices?.getUserMedia) return null;
  return {
    speaker: createSpeaker(),
    listen: async (onPiece, onLevel) => {
      speakers(); // while the press that started this still counts
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        throw new NoMicrophone(NO_MICROPHONE);
      }
      const audio = new AudioContext();
      try {
        await audio.audioWorklet.addModule("/voice/capture.js");
      } catch (error) {
        for (const track of stream.getTracks()) track.stop();
        void audio.close();
        throw error;
      }
      const capture = new AudioWorkletNode(audio, "capture", { numberOfOutputs: 0 });
      let muted = false;
      capture.port.onmessage = ({ data }: MessageEvent<{ sound: ArrayBuffer; peak: number }>) => {
        if (muted) return;
        onLevel(Math.min(1, data.peak * 1.6));
        onPiece(toBase64(data.sound));
      };
      audio.createMediaStreamSource(stream).connect(capture);
      return {
        stop: () => {
          capture.port.onmessage = null;
          for (const track of stream.getTracks()) track.stop();
          void audio.close();
        },
        mute: (on) => {
          muted = on;
          for (const track of stream.getTracks()) track.enabled = !on;
          if (on) onLevel(0);
        },
      };
    },
  };
}
