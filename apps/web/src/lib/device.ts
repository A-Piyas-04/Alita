"use client";

import {
  type DeviceHands,
  type DeviceSide,
  SHOWS_UP_EVERY,
  deviceWorker,
  keys,
  newId,
} from "@alita/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { createStored } from "./browser";
import { calls } from "./data";
import { desktop } from "./desktop";

const stored = createStored("alita-device", "");
/** This browser, or this computer in the desktop app. */
export function deviceId() {
  if (!stored.read()) stored.write(newId());
  return stored.read();
}

const SYSTEMS = [
  [/windows/i, "Windows"],
  [/android/i, "Android"],
  [/iphone|ipad/i, "iOS"],
  [/mac os/i, "Mac"],
  [/linux|cros/i, "Linux"],
] as const;
const BROWSERS = [
  [/edg/i, "Edge"],
  [/opr\//i, "Opera"],
  [/firefox|fxios/i, "Firefox"],
  [/chrome|crios/i, "Chrome"],
  [/safari/i, "Safari"],
] as const;
/** "Chrome on Windows": enough to tell one's own devices apart. */
export function browserName(agent: string) {
  const [browser, system] = [BROWSERS, SYSTEMS].map((l) => l.find(([is]) => is.test(agent))?.[1]);
  return `${browser ?? "Browser"}${system ? ` on ${system}` : ""}`;
}

/** Says this device is here, and does on it what she was asked for. */
export function useDevice(go: (address: string) => void) {
  const client = useQueryClient();
  const worker = useMemo(() => {
    const side: DeviceSide = {
      id: deviceId,
      about: async (): Promise<DeviceHands> => {
        const computer = await desktop()?.about();
        const none = { apps: [], folders: [], scripts: [] };
        return computer
          ? {
              platform: "desktop",
              name: computer.name,
              can: computer.can,
              offers: computer.offers,
            }
          : {
              platform: "web",
              name: browserName(navigator.userAgent),
              can: ["device.continue"],
              offers: none,
            };
      },
      perform: async ({ tool, args }) => {
        if (tool === "device.continue") {
          const id = String(args.conversation ?? "");
          go(id ? `/chat?conversation=${id}` : "/chat");
          return { ok: true, words: "It's open there" };
        }
        return (
          (await desktop()?.perform({ tool, args })) ?? {
            ok: false,
            words: "A browser can't do that.",
          }
        );
      },
    };
    return deviceWorker(calls, side);
  }, [go]);

  useEffect(() => {
    // The desktop app is there also while its window is hidden. A tab in the background isn't.
    const show = () => {
      if (desktop() || !document.hidden) worker.showUp().catch(() => undefined);
    };
    show();
    const timer = setInterval(show, SHOWS_UP_EVERY);
    const seen = () => {
      show();
      if (!document.hidden) void client.invalidateQueries({ queryKey: keys.actions });
    };
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [worker, client]);
  // A changed action is all it takes to look whether one of them is for here.
  useQuery({
    queryKey: [...keys.actions, "here"],
    queryFn: () => worker.work().then(() => null),
    gcTime: 0,
    retry: false,
  });
}
