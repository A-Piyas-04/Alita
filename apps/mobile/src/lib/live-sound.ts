import { type LiveSound, NoMicrophone } from "@alita/api-client";
import { PermissionsAndroid } from "react-native";
import { native } from "../../modules/alita-voice";
import { NO_MICROPHONE } from "./ear";

/** Asks when it has to. Android remembers the answer. */
export const mayListen = async () =>
  (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO!)) ===
  PermissionsAndroid.RESULTS.GRANTED;

/**
 * Hearing and speaking at the same time, with the phone's own echo cancelling. That is native work,
 * so a build without that part answers null and the phone's recogniser does it instead.
 */
export function phoneSound(): LiveSound | null {
  if (!native) return null;
  const phone = native;
  return {
    speaker: {
      play: (sound) => phone.play(sound),
      stop: () => phone.flush(),
      duck: (on) => phone.duck(on),
      onPlaying: (listener) => {
        phone.removeAllListeners("onPlaying");
        phone.addListener("onPlaying", ({ playing }) => listener(playing));
      },
    },
    listen: async (onPiece, onLevel) => {
      let muted = false;
      const heard = phone.addListener("onPiece", ({ sound, peak }) => {
        if (muted) return;
        onLevel(Math.min(1, peak * 1.6));
        onPiece(sound);
      });
      if (!(await mayListen()) || !(await phone.start())) {
        heard.remove();
        throw new NoMicrophone(NO_MICROPHONE);
      }
      return {
        stop: () => {
          heard.remove();
          phone.removeAllListeners("onPlaying");
          phone.stop();
        },
        mute: (on) => {
          muted = on;
          phone.mute(on);
          if (on) onLevel(0);
        },
      };
    },
  };
}
