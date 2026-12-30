"use client";

import { AppWindow, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useVoiceHands } from "@/components/chat/hands";
import { DialogsProvider } from "@/components/dialogs";
import { LiveCard } from "@/components/live";
import { OrbitButton } from "@/components/orbit";
import { IconButton } from "@/components/ui";
import { desktop } from "@/lib/desktop";
import { useDevice } from "@/lib/device";
import { useGo, useShortcut } from "@/lib/go";
import { useRealtime } from "@/lib/realtime";
import { useSession } from "@/lib/session";
import { talk, useTalk } from "@/lib/talk";

/** The Orbit on top of whatever someone works in. The desktop app shows this in a window of its own. */
export function Float() {
  const { status } = useSession();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.documentElement.dataset.float = "";
    const watch = new ResizeObserver(([entry]) => {
      const size = entry?.target.getBoundingClientRect();
      if (size) void desktop()?.fit(Math.ceil(size.width), Math.ceil(size.height));
    });
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return (
    <main ref={box} className="w-fit p-3">
      <h1 className="sr-only">ALITA</h1>
      {status === "in" ? (
        <DialogsProvider>
          <Companion />
        </DialogsProvider>
      ) : (
        <OrbitButton
          state="off"
          size={64}
          className="float size-20"
          label="Sign in to ALITA"
          onClick={() => void desktop()?.front("/sign-in")}
        />
      )}
    </main>
  );
}

function Companion() {
  const go = useGo();
  useRealtime();
  useVoiceHands();
  useDevice(go);
  useShortcut();
  const talking = useTalk().phase !== "off";
  return (
    <div className="group grab flex w-fit flex-col items-end gap-1">
      <div className="float flex rounded-full opacity-0 transition-opacity duration-(--motion-base) group-focus-within:opacity-100 group-hover:opacity-100">
        <IconButton label="Open ALITA" size="size-12" onClick={() => void desktop()?.front()}>
          <AppWindow size={18} aria-hidden />
        </IconButton>
        <IconButton
          label="Hide the Orbit"
          size="size-12"
          onClick={() => {
            talk.stop();
            void desktop()?.floating(false);
          }}
        >
          <X size={18} aria-hidden />
        </IconButton>
      </div>
      {talking ? (
        <LiveCard className="w-[23rem]" />
      ) : (
        <OrbitButton
          state="idle"
          size={64}
          className="float size-20"
          label="Talk to ALITA"
          onClick={() => void talk.start()}
        />
      )}
    </div>
  );
}
