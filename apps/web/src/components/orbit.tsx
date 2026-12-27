import { cx } from "./ui";

export type OrbitState = "idle" | "listening" | "thinking" | "speaking" | "off";

/** The logo's point of light and its tilted ring. The only thing in the app that moves by itself. */
export function Orbit({
  state,
  level = 0,
  size = 64,
}: {
  state: OrbitState;
  level?: number;
  size?: number;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden
      className={cx("orbit", `orbit-${state}`)}
      style={{ "--level": level } as React.CSSProperties}
    >
      <g transform="rotate(-24 32 32)">
        <ellipse className="orbit-ring" cx="32" cy="32" rx="28" ry="13" pathLength={100} />
        <ellipse className="orbit-light" cx="32" cy="32" rx="28" ry="13" pathLength={100} />
      </g>
      <circle className="orbit-point" cx="32" cy="32" r="7" />
    </svg>
  );
}

export function OrbitButton({
  label,
  ...orbit
}: { label: string; state: OrbitState; level?: number; size?: number } & Omit<
  React.ComponentProps<"button">,
  "children"
>) {
  const { state, level, size, className, ...button } = orbit;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...button}
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full", className)}
    >
      <Orbit state={state} level={level} size={size} />
    </button>
  );
}
