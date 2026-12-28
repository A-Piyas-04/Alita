"use client";

import { type RefObject, useLayoutEffect, useRef } from "react";
import { DEEPER, ORDER } from "./nav";

/**
 * How things move. One idea everywhere: things come from somewhere and go back there.
 * What React removes is kept on screen, out of reach, until it has finished leaving.
 */

export const calm = () =>
  typeof window.matchMedia !== "function" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const EASE = "cubic-bezier(0.2, 0, 0, 1)";

// ---------------------------------------------------------------- which way we are going
type Way = "in" | "out" | "next" | "back";

const rank = (path: string) => ORDER.findIndex((p) => path === p || path.startsWith(`${p}/`));
/** Beside each other in the sidebar, behind More on a phone. */
const depth = (path: string) =>
  path.split("/").length -
  (window.matchMedia("(min-width: 1024px)").matches || !DEEPER.some((p) => path.startsWith(p))
    ? 1
    : 0);

let last: string | null = null;
/** Deeper is forwards into the screen, shallower is out of it, neighbours are beside each other. */
export function goTo(path: string) {
  const from = last;
  last = path;
  if (from === null || from === path) return;
  const deeper = depth(path) - depth(from);
  const way: Way =
    deeper > 0 ? "in" : deeper < 0 ? "out" : rank(path) >= rank(from) ? "next" : "back";
  document.documentElement.dataset.way = way;
}

// ---------------------------------------------------------------- where it was pressed
let press = { x: 0, y: 0, at: 0 };
export function watchPresses() {
  const seen = (e: PointerEvent) => (press = { x: e.clientX, y: e.clientY, at: e.timeStamp });
  window.addEventListener("pointerdown", seen, true);
  return () => window.removeEventListener("pointerdown", seen, true);
}
/** The press that caused this, or whatever the keyboard was on. */
export function origin() {
  if (performance.now() - press.at < 1500) return { x: press.x, y: press.y };
  const box = document.activeElement?.getBoundingClientRect();
  return box && box.width && document.activeElement !== document.body
    ? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

// ---------------------------------------------------------------- leaving
interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Puts something React has let go of back where it was, only to be looked at. */
function ghost(node: HTMLElement, place: Place, className: string, layer = "5") {
  const box = document.createElement("div");
  box.className = `ghost ${className}`;
  box.inert = true;
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, {
    left: `${place.left}px`,
    top: `${place.top}px`,
    width: `${place.width}px`,
    height: `${place.height}px`,
    zIndex: layer,
  });
  for (const el of [node, ...node.querySelectorAll("[id]")]) el.removeAttribute("id");
  node.style.width = `${place.width}px`;
  node.style.height = `${place.height}px`;
  node.style.margin = "0";
  box.append(node);
  document.body.append(box);
  return box;
}

const gone = (box: HTMLElement) => {
  const remove = () => box.remove();
  // The clock is a safety net: a hidden tab may never finish an animation.
  setTimeout(remove, 700);
  const ending = box
    .getAnimations({ subtree: true })
    .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
  void Promise.allSettled(ending.map((a) => a.finished)).then(remove);
};

const scrolled = (node: HTMLElement) =>
  [node, ...node.querySelectorAll<HTMLElement>("*")]
    .filter((el) => el.scrollTop || el.scrollLeft)
    .map((el) => [el, el.scrollTop, el.scrollLeft] as const);

/** Plays `className` on this element after React has taken it away, however that happened. */
export function useLeaving<T extends HTMLElement>(
  ref: RefObject<T | null>,
  className: string | (() => string),
  { layer, onGhost }: { layer?: string; onGhost?: (box: HTMLElement, node: T) => void } = {},
) {
  const how = useRef({ className, layer, onGhost });
  useLayoutEffect(() => {
    how.current = { className, layer, onGhost };
  });
  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      if (!node || calm()) return;
      const place = node.getBoundingClientRect();
      if (!place.width || !place.height) return;
      const scroll = scrolled(node);
      const { className: name, layer: z, onGhost: also } = how.current;
      queueMicrotask(() => {
        if (node.isConnected) return;
        const box = ghost(node, place, typeof name === "function" ? name() : name, z);
        also?.(box, node);
        for (const [el, top, left] of scroll) el.scrollTo({ top, left, behavior: "instant" });
        gone(box);
      });
    };
  }, [ref]);
}

// ---------------------------------------------------------------- making room
/** A place whose height follows what is in it, instead of jumping. */
export function useHeight<T extends HTMLElement>(ref: RefObject<T | null>, when: unknown) {
  const before = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = before.current;
    const to = el.offsetHeight;
    before.current = to;
    if (from === null || Math.abs(from - to) < 2 || calm()) return;
    el.animate(
      [
        { height: `${from}px`, overflow: "clip" },
        { height: `${to}px`, overflow: "clip" },
      ],
      { duration: 280, easing: EASE },
    );
  }, [ref, when]);
}

/** A list whose rows arrive, leave and change places instead of blinking. */
export function useFlow<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const rows = useRef<Map<HTMLElement, Place> | null>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const old = rows.current;
    const now = new Map<HTMLElement, Place>();
    for (const row of list.children as Iterable<HTMLElement>) {
      const inside = row.offsetParent === list;
      now.set(row, {
        left: row.offsetLeft - (inside ? 0 : list.offsetLeft),
        top: row.offsetTop - (inside ? 0 : list.offsetTop),
        width: row.offsetWidth,
        height: row.offsetHeight,
      });
    }
    rows.current = now;
    if (!old || calm()) return;
    const at = list.getBoundingClientRect();
    let order = 0;
    for (const [row, place] of now) {
      const was = old.get(row);
      if (!was)
        row.animate(
          [
            { opacity: 0, transform: "perspective(900px) translateY(-14px) rotateX(-28deg)" },
            { opacity: 1, transform: "perspective(900px)" },
          ],
          { duration: 340, delay: 40 * order++, easing: EASE, fill: "backwards" },
        );
      else if (Math.abs(was.top - place.top) > 1 || Math.abs(was.left - place.left) > 1)
        row.animate(
          [
            { transform: `translate(${was.left - place.left}px, ${was.top - place.top}px)` },
            { transform: "none" },
          ],
          { duration: 300, easing: EASE },
        );
    }
    for (const [row, was] of old) {
      if (row.isConnected || !was.height) continue;
      gone(
        ghost(row, { ...was, left: was.left + at.left, top: was.top + at.top }, "row-out", "30"),
      );
    }
  });
  return ref;
}

// ---------------------------------------------------------------- light and dark
/** The new light spreads from where the switch was pressed. */
export function spread(change: () => void) {
  const root = document.documentElement;
  if (calm() || !document.startViewTransition || document.visibilityState !== "visible")
    return change();
  const { x, y } = origin();
  const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.dataset.spreading = "";
  const turn = document.startViewTransition(change);
  void turn.ready.then(
    () =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
        { duration: 620, easing: EASE, pseudoElement: "::view-transition-new(root)" },
      ),
    () => undefined,
  );
  void turn.finished.finally(() => delete root.dataset.spreading);
}
