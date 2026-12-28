"use client";

import { useEffect, useRef, useState } from "react";
import { calm } from "@/lib/motion";
import { type OrbitDrawing, type OrbitState, startOrbit } from "@/lib/orbit-gl";
import { cx } from "./ui";

export type { OrbitState };

/**
 * The logo's point of light in its rings, as a thing you could pick up.
 * The flat drawing is there from the first paint and stays when the browser can't do 3D.
 */
export function Orbit({
  state,
  level = 0,
  size = 64,
  follow,
  flat,
}: {
  state: OrbitState;
  level?: number;
  size?: number;
  /** Only the drawing. For small ones that come and go. */
  flat?: boolean;
  /** Leans towards the pointer. For the large one only. */
  follow?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<OrbitDrawing | null>(null);
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const still = calm();
    const started = startOrbit(el, still);
    drawing.current = started;
    if (!started) return;
    const shown = requestAnimationFrame(() => setSolid(true));
    const button = el.closest("button, a");
    const touch = () => started.wake(2500);
    button?.addEventListener("pointerenter", touch);
    const move = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const x = (e.clientX - box.x - box.width / 2) / window.innerWidth;
      const y = (e.clientY - box.y - box.height / 2) / window.innerHeight;
      started.lean(x * 1.1, y * 0.9);
    };
    if (follow && !still) window.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(shown);
      button?.removeEventListener("pointerenter", touch);
      window.removeEventListener("pointermove", move);
      drawing.current = null;
      started.stop();
    };
  }, [follow]);
  useEffect(() => drawing.current?.set(state, level), [state, level, solid]);

  return (
    <span
      aria-hidden
      className={cx("orbit", `orbit-${state}`, solid && "orbit-solid")}
      style={{ width: size, height: size, "--level": level } as React.CSSProperties}
    >
      <svg viewBox="0 0 64 64">
        <g transform="rotate(-24 32 32)">
          <ellipse className="orbit-ring" cx="32" cy="32" rx="28" ry="13" pathLength={100} />
          <ellipse className="orbit-light" cx="32" cy="32" rx="28" ry="13" pathLength={100} />
        </g>
        <circle className="orbit-point" cx="32" cy="32" r="7" />
      </svg>
      {!flat && <canvas ref={canvas} />}
    </span>
  );
}

export function OrbitButton({
  label,
  ...orbit
}: {
  label: string;
  state: OrbitState;
  level?: number;
  size?: number;
  follow?: boolean;
} & Omit<React.ComponentProps<"button">, "children">) {
  const { state, level, size, follow, className, ...button } = orbit;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...button}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full transition-transform duration-(--motion-base) hover:scale-105 active:scale-90",
        className,
      )}
    >
      <Orbit state={state} level={level} size={size} follow={follow} />
    </button>
  );
}
