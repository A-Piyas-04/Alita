import { type Ear, type EarEvents, type EarRun, joined } from "@alita/api-client";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import {
  type ExpoSpeechRecognitionErrorCode,
  ExpoSpeechRecognitionModule as Recogniser,
} from "expo-speech-recognition";
import { AppState, Platform } from "react-native";
import { native } from "../../modules/alita-voice";

export const NO_MICROPHONE = "I need the microphone for that. Allow it in your phone's settings.";
export const NO_LANGUAGE = "This phone can't turn that language into text yet.";
const PROBLEM: Partial<Record<ExpoSpeechRecognitionErrorCode, string>> = {
  "not-allowed": NO_MICROPHONE,
  "service-not-allowed": "This phone has no speech recognition switched on. Typing works.",
  "language-not-supported": NO_LANGUAGE,
  network: "I need a connection to hear you. Type it, and I'll get it later.",
};
/** Pauses, not problems. The recogniser starts again. */
const PAUSES = new Set<string>(["no-speech", "speech-timeout", "aborted"]);
/** While it works, it reports the loudness ten times a second. */
const DEAF_AFTER = 2000;
/** Before the first sign of life, and for recognisers that never report any loudness. */
const PATIENCE = 6000;
const MOST_WAKES = 4;
const CONTINUOUS_SINCE = 33;
const AWAKE = "alita-listening";

/** Android lists what it can hear from version 13 on. Before that, trying is the only way. */
async function canHear(lang: string) {
  try {
    const { locales } = await Recogniser.getSupportedLocales({});
    const base = lang.slice(0, 2).toLowerCase();
    return !locales.length || locales.some((l) => l.toLowerCase().startsWith(base));
  } catch {
    return true;
  }
}

/** Offers the missing language to the phone's own recogniser. False when it can't. */
export async function fetchLanguage(lang: string): Promise<boolean> {
  try {
    await Recogniser.androidTriggerOfflineModelDownload({ locale: lang });
    return true;
  } catch {
    return false;
  }
}

function listen(lang: string, names: readonly string[], events: EarEvents): EarRun {
  let settled = "";
  let interim = "";
  let open = true;
  let away = AppState.currentState === "background";
  let stalled = false;
  let reports = false;
  let wakes = 0;
  let pulse: ReturnType<typeof setTimeout> | undefined;

  const said = () => joined(settled, interim);
  const settle = () => {
    settled = said();
    interim = "";
  };
  // Some recognisers stop after a silence, or never really start, and tell nobody.
  const alive = () => {
    clearTimeout(pulse);
    pulse = setTimeout(
      () => {
        wakes += 1;
        if (wakes > MOST_WAKES)
          return fail("The microphone went quiet on me. Another app may be using it.");
        Recogniser.abort();
      },
      reports ? DEAF_AFTER : PATIENCE,
    );
  };
  const begin = () => {
    stalled = false;
    Recogniser.start({
      lang,
      interimResults: true,
      continuous: Number(Platform.Version) >= CONTINUOUS_SINCE,
      contextualStrings: [...names],
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    });
    alive();
  };
  const finish = () => {
    open = false;
    clearTimeout(pulse);
    for (const s of subs) s.remove();
    native?.yieldMicrophone(false);
    void deactivateKeepAwake(AWAKE).catch(() => undefined);
  };
  const fail = (problem: string) => {
    if (!open) return;
    finish();
    Recogniser.abort();
    events.onProblem(problem);
  };
  const subs = [
    Recogniser.addListener("result", ({ isFinal, results }) => {
      wakes = 0;
      alive();
      interim = results[0]?.transcript ?? "";
      if (isFinal) settle();
      events.onText(said(), isFinal);
    }),
    Recogniser.addListener("volumechange", ({ value }) => {
      reports = true;
      wakes = 0;
      alive();
      events.onLevel(Math.max(0, Math.min(1, value / 10)));
    }),
    Recogniser.addListener("error", ({ error }) => {
      if (error === "no-speech" || error === "speech-timeout") wakes = 0;
      // Android takes the microphone away from a covered app. It comes back with the app.
      if (away || PAUSES.has(error)) return;
      fail(PROBLEM[error] ?? "I couldn't hear that. Try again, or type it.");
    }),
    // Older phones stop on their own after every pause. Keep going until the user says so.
    Recogniser.addListener("end", () => {
      clearTimeout(pulse);
      settle();
      if (!open) return;
      if (away) stalled = true;
      else begin();
    }),
    AppState.addEventListener("change", (now) => {
      away = now === "background";
      if (!away && stalled && open) begin();
    }),
  ];
  // Waiting for her name would keep the microphone from the recogniser.
  native?.yieldMicrophone(true);
  // A dark screen would stop the recording with it.
  void activateKeepAwakeAsync(AWAKE).catch(() => undefined);
  begin();
  return {
    stop: async () => {
      finish();
      Recogniser.abort();
      return said();
    },
    cancel: () => {
      finish();
      Recogniser.abort();
    },
  };
}

/** The phone's own recogniser, kept going for as long as someone talks. */
export const phoneEar: Ear = {
  blind: false,
  async start({ lang, names = [] }, events) {
    const no = (problem: string) => {
      events.onProblem(problem);
      return null;
    };
    if (!Recogniser.isRecognitionAvailable())
      return no("This phone has no speech recognition. Typing works.");
    if (!(await Recogniser.requestPermissionsAsync()).granted) return no(NO_MICROPHONE);
    if (!(await canHear(lang))) return no(NO_LANGUAGE);
    return listen(lang, names, events);
  },
};
