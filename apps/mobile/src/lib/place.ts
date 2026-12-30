import {
  type Open,
  type UiAction,
  type Where,
  addressOf,
  openingOf,
  screenAt,
  thingOpen,
} from "@alita/api-client";
import { router, useGlobalSearchParams, usePathname } from "expo-router";
import { useEffect } from "react";
import { deviceId } from "./device";

/** What is on screen, for whoever isn't drawn by React. */
const now = { path: "/today", tab: null as string | null, agent: null as string | null };
let day: string | null = null;
let opened: Open | null = null;

export const nowOpen = (open: Open | null) => {
  opened = open;
};
/** The day the calendar shows. */
export const nowOn = (to: string | null) => {
  day = to;
};
export const agentHere = () => (now.path === "/chat" ? now.agent : null);

/** Keeps the above true. Once, near the top. */
export function useWhereabouts() {
  const path = usePathname();
  const { tab, agent } = useGlobalSearchParams<{ tab?: string; agent?: string }>();
  useEffect(() => {
    Object.assign(now, { path, tab: tab ?? null, agent: agent ?? null });
  }, [path, tab, agent]);
}

/** Where they are while they say something, so that "move this" means something. */
export function here(): Where {
  const screen = screenAt(now.path, now.tab);
  return {
    device: "android",
    device_id: deviceId(),
    screen,
    day: screen === "planner" ? day : null,
    ...thingOpen(opened),
  };
}

/** Does what she decided to show. On a small screen, pointing at a thing means opening it. */
export function show(actions: readonly UiAction[], open: (open: Open | null) => void) {
  for (const { type, screen, day: on, entity_id: id, entity_type: thing } of actions) {
    if (type === "navigate" && screen) {
      open(null);
      router.navigate(addressOf(screen, on) as "/today");
    } else if (id && thing) {
      const opening = openingOf(thing, id);
      if (opening) open(opening);
    }
  }
}
