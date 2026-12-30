"use client";

import type { DeviceHands, JobDone } from "@alita/api-client";

export type DesktopKind = "apps" | "folders" | "scripts";
export interface DesktopAbout extends Pick<DeviceHands, "name" | "can"> {
  offers: Record<DesktopKind, string[]>;
  shortcut: string;
  /** Whether the shortcut could be taken. Another program may have it. */
  listening: boolean;
  atLogin: boolean;
  tellsWindow: boolean;
}
/** What `apps/desktop` lets this page do on the computer. Paths stay on the other side. */
interface Desktop {
  about: () => Promise<DesktopAbout>;
  perform: (job: { tool: string; args: unknown }) => Promise<JobDone>;
  pick: (kind: DesktopKind) => Promise<DesktopAbout>;
  drop: (kind: DesktopKind, name: string) => Promise<DesktopAbout>;
  change: (
    to: Partial<Pick<DesktopAbout, "shortcut" | "atLogin" | "tellsWindow">>,
  ) => Promise<DesktopAbout>;
  /** Brings the large window up, at an address if there is one. */
  front: (address?: string) => Promise<void>;
  floating: (on: boolean) => Promise<void>;
  /** Makes the small window as large as what it shows. */
  fit: (width: number, height: number) => Promise<void>;
  onTalk: (listener: (windowInFront: string | null) => void) => void;
  onGo: (listener: (address: string) => void) => void;
}
/** Only there inside the desktop app. */
export const desktop = () =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { alitaDesktop?: Desktop }).alitaDesktop;

/** The small window that stays on top of the others. */
export const isFloat = () => typeof window !== "undefined" && window.location.pathname === "/float";

let front: string | null = null;
/** What was in front when they called her with the shortcut. */
export const inFront = () => front;
export const nowInFront = (title: string | null) => {
  front = title;
};
