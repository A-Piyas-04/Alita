"use client";

import {
  type Open,
  type UiAction,
  type Where,
  addressOf,
  openingOf,
  screenAt,
  thingOpen,
} from "@alita/api-client";
import { desktop, inFront } from "./desktop";
import { deviceId } from "./device";

let opened: Open | null = null;
/** The dialogs say what is open. Nothing on screen depends on it, so nobody has to be told. */
export const nowOpen = (open: Open | null) => {
  opened = open;
};

/** Where they are while they say something. */
export function here(): Where {
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  return {
    device: desktop() ? "desktop" : "web",
    device_id: deviceId(),
    app: inFront(),
    screen: screenAt(pathname, params.get("tab")),
    day: params.get("day"),
    ...thingOpen(opened),
  };
}

const FOR = 4_000;
const APPEARS_WITHIN = 5_000;
/** Shows where something is. It may still be loading, so this keeps looking for a moment. */
export function pointAt(id: string) {
  const until = Date.now() + APPEARS_WITHIN;
  const look = () => {
    const found = document.querySelector<HTMLElement>(`[data-entity~="${CSS.escape(id)}"]`);
    if (!found) return void (Date.now() < until && setTimeout(look, 200));
    found.scrollIntoView({ block: "center" });
    found.classList.add("pointed-at");
    setTimeout(() => found.classList.remove("pointed-at"), FOR);
  };
  look();
}

/** Does what she decided to show, in the order she decided it. */
export function follow(
  actions: readonly UiAction[],
  go: (address: string) => void,
  open: (open: Open | null) => void,
) {
  for (const { type, screen, day, entity_id: id, entity_type: thing } of actions) {
    if (type === "navigate" && screen) {
      open(null);
      go(addressOf(screen, day));
    } else if (type === "open_entity" && id && thing) {
      const opening = openingOf(thing, id);
      if (opening) open(opening);
      else pointAt(id);
    } else if (type === "highlight" && id) pointAt(id);
  }
}
