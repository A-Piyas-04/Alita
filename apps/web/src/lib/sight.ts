"use client";

import type { Attached } from "@alita/api-client";
import { useSyncExternalStore } from "react";
import { calls } from "./data";

/**
 * What she may see: the screen or window they picked, or their camera. It starts with a press, shows
 * while it is on, and only ever sends one picture along with something they say.
 */
export type Source = "screen" | "camera";
export interface Sight {
  source: Source | null;
  stream: MediaStream | null;
  problem: string | null;
}

const OFF: Sight = { source: null, stream: null, problem: null };
const LONGEST = 1600; // enough to read a screen, small enough to send at once
let now = OFF;
let video: HTMLVideoElement | null = null;
const tellers = new Set<() => void>();
const set = (to: Sight) => {
  now = to;
  for (const tell of tellers) tell();
};

export const canShow = (source: Source) =>
  typeof navigator !== "undefined" &&
  Boolean(navigator.mediaDevices) &&
  (source === "camera" || "getDisplayMedia" in navigator.mediaDevices);

const NO: Record<Source, string> = {
  screen: "Your browser didn't share a screen, so I can't see anything.",
  camera: "I can't use the camera. Allow it in your browser, then try again.",
};

async function start(source: Source) {
  stop();
  try {
    const stream =
      source === "screen"
        ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    // The browser's own "stop sharing" counts too.
    stream.getVideoTracks()[0]?.addEventListener("ended", stop);
    await video.play();
    set({ source, stream, problem: null });
  } catch {
    stop();
    set({ ...OFF, problem: NO[source] });
  }
}

function stop() {
  for (const track of now.stream?.getTracks() ?? []) track.stop();
  for (const track of (video?.srcObject as MediaStream | null)?.getTracks() ?? []) track.stop();
  if (video) video.srcObject = null;
  video = null;
  if (now !== OFF) set(OFF);
}

function picture(): Promise<Blob | null> {
  if (!video?.videoWidth) return Promise.resolve(null);
  const scale = Math.min(1, LONGEST / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
}

/** One look, already with the server. Null when nothing is shown. It is deleted after a day. */
async function look(): Promise<Attached | null> {
  const source = now.source;
  const taken = source && (await picture());
  if (!taken) return null;
  const name = source === "screen" ? "Your screen.jpg" : "Your camera.jpg";
  try {
    const { id, kind } = await calls.addFile(taken, name, { glance: true });
    return { id, name, kind };
  } catch {
    if (now.source) set({ ...now, problem: "That picture didn't reach me." });
    return null;
  }
}

export const sight = { start, stop, look, read: () => now };
const subscribe = (tell: () => void) => {
  tellers.add(tell);
  return () => {
    tellers.delete(tell);
  };
};
export const useSight = () => useSyncExternalStore(subscribe, sight.read, () => OFF);
