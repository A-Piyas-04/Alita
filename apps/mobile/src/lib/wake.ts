import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { useToast } from "@/components/toast";
import { native } from "../../modules/alita-voice";
import { NO_MICROPHONE } from "./ear";
import { mayListen } from "./live-sound";
import { createStored } from "./stored";
import { talk } from "./talk";

/** Kept on this phone: each one listens for itself. */
const wanted = createStored("wake", false);
export const canWait = native !== null;

// "Stop listening" on the notification means it, also the next time the app opens.
native?.addListener("onEnd", () => {
  if (talk.read().phase === "off") wanted.write(false);
});

/** Waits for "Hey ALITA" while someone is signed in, with the app in sight or not. */
export function useWake() {
  const on = wanted.useValue();
  useEffect(() => {
    if (!native || !on) return;
    const phone = native;
    // Android only lets this begin while the app is in front.
    const begin = () => {
      if (AppState.currentState === "active") phone.wake(true).catch(() => undefined);
    };
    begin();
    const seen = AppState.addEventListener("change", begin);
    return () => {
      seen.remove();
      phone.wake(false).catch(() => undefined);
    };
  }, [on]);
}

export function useWakeSetting() {
  const toast = useToast();
  const set = useCallback(
    async (to: boolean) => {
      if (to && !(await mayListen())) return toast({ text: NO_MICROPHONE, bad: true });
      wanted.write(to);
    },
    [toast],
  );
  return { on: wanted.useValue(), set };
}

/** Whether the phone's assistant button opens her. Looked up again on the way back from the settings. */
export function useIsAssistant() {
  const [is, setIs] = useState(() => native?.isAssistant() ?? false);
  useEffect(() => {
    const seen = AppState.addEventListener("change", () => setIs(native?.isAssistant() ?? false));
    return () => seen.remove();
  }, []);
  return is;
}
export const openAssistantSettings = () => native?.openAssistantSettings();
