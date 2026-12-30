"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import { desktop, isFloat, nowInFront } from "./desktop";
import { talk } from "./talk";

/** To another screen. The small window on the desktop stays as it is and brings up the large one. */
export function useGo() {
  const router = useRouter();
  return useCallback(
    (address: string) => {
      if (isFloat()) void desktop()?.front(address);
      else router.push(address);
    },
    [router],
  );
}

/** What the desktop app passes on: the shortcut, and where the small window wants the large one. */
export function useShortcut() {
  const router = useRouter();
  useEffect(() => {
    const computer = desktop();
    computer?.onGo((address) => router.push(address));
    computer?.onTalk((title) => {
      nowInFront(title);
      if (talk.read().phase === "off") void talk.start();
      else talk.stop();
    });
  }, [router]);
}
