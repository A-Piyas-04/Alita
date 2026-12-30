import {
  type DeviceHands,
  type DeviceSide,
  type JobDone,
  SHOWS_UP_EVERY,
  deviceWorker,
  keys,
  newId,
} from "@alita/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Device from "expo-device";
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState, Linking } from "react-native";
import { native } from "../../modules/alita-voice";
import { calls } from "./data";
import { device } from "./notifications";
import { createStored } from "./stored";

/** Whether she may open things here at all. What exactly is in the list of tools. */
export const helps = createStored("helps-here", true);

export function deviceId() {
  if (!device.read().id) device.write({ ...device.read(), id: newId() });
  return device.read().id;
}

const OPENS = ["device.open_link", "device.navigate", "device.call"];
const NEEDS_NATIVE = ["device.open_app", "device.alarm", "device.timer"];

const done = (words: string): JobDone => ({ ok: true, words });
const not = (words: string): JobDone => ({ ok: false, words });
const NO_CLOCK = "I found no clock app that takes that.";
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Only what is in this list, and only through apps the phone already has. */
export async function perform({
  tool,
  args,
}: Parameters<DeviceSide["perform"]>[0]): Promise<JobDone> {
  if (tool !== "device.continue" && !helps.read()) return not("That's switched off on this phone.");
  const label = text(args.label) || "ALITA";
  switch (tool) {
    case "device.continue": {
      const conversation = text(args.conversation);
      router.navigate(
        conversation ? { pathname: "/chat", params: { conversation } } : { pathname: "/chat" },
      );
      return done("It's open there");
    }
    case "device.open_link": {
      const url = text(args.url);
      if (!/^https?:\/\//i.test(url)) return not("That isn't a web page.");
      await Linking.openURL(url);
      return done("Opened the page");
    }
    case "device.navigate":
      await Linking.openURL(`geo:0,0?q=${encodeURIComponent(text(args.place))}`);
      return done(`Opened the map at ${text(args.place)}`);
    case "device.call": {
      // The phone app opens with the number. Whoever holds the phone calls, or doesn't.
      const number = text(args.number).replace(/[^\d+]/g, "");
      if (!number) return not("That isn't a phone number.");
      await Linking.openURL(`tel:${number}`);
      return done("The number is in your phone app");
    }
    case "device.open_app": {
      const opened = await native?.openApp(text(args.app));
      return opened
        ? done(`Opened ${opened}`)
        : not(`I found no app called ${text(args.app)} on this phone.`);
    }
    case "device.alarm": {
      const [hour = 0, minute = 0] = text(args.time).split(":").map(Number);
      const set = await native?.setAlarm(hour, minute, label);
      return set ? done(`Alarm set for ${text(args.time)}`) : not(NO_CLOCK);
    }
    case "device.timer": {
      const minutes = Number(args.minutes);
      const set = await native?.setTimer(Math.round(minutes * 60), label);
      return set ? done(`${minutes} minutes are running`) : not(NO_CLOCK);
    }
    default:
      return not("I can't do that on a phone.");
  }
}

const about = async (): Promise<DeviceHands> => ({
  platform: "android",
  name: (Device.deviceName ?? Device.modelName ?? "Phone").slice(0, 80),
  can: ["device.continue", ...(helps.read() ? [...OPENS, ...(native ? NEEDS_NATIVE : [])] : [])],
  offers: { apps: [], folders: [], scripts: [] },
});
const worker = deviceWorker(calls, { id: deviceId, about, perform });

/** Says the phone is here, and does on it what she was asked for. */
export function useDevice() {
  const client = useQueryClient();
  const on = helps.useValue();
  useEffect(() => {
    const show = () => {
      if (AppState.currentState === "active") worker.showUp().catch(() => undefined);
    };
    show();
    const timer = setInterval(show, SHOWS_UP_EVERY);
    const seen = AppState.addEventListener("change", (now) => {
      if (now !== "active") return;
      show();
      void client.invalidateQueries({ queryKey: [...keys.actions, "here"] });
    });
    return () => {
      clearInterval(timer);
      seen.remove();
    };
  }, [client, on]);
  useQuery({
    queryKey: [...keys.actions, "here"],
    queryFn: async () => {
      // Android opens nothing for an app nobody sees, so what comes meanwhile waits.
      if (AppState.currentState === "active") await worker.work();
      return null;
    },
    gcTime: 0,
    retry: false,
  });
}
