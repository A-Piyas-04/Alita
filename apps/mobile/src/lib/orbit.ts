import { type Palette, orbitShader } from "@alita/tokens";
import { Skia } from "@shopify/react-native-skia";
import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  SensorType,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedSensor,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useColors, useScheme } from "./theme";

export type OrbitState =
  | "idle"
  | "listening"
  | "thinking"
  | "working"
  | "speaking"
  | "permission"
  | "reconnecting"
  | "muted"
  | "off";

/** The same drawing as on the web, from spec/design/orbit.glsl. */
export const orbit = Skia.RuntimeEffect.Make(`uniform float uSize;
${orbitShader}
vec4 main(vec2 at) { return orbit(vec2(at.x, uSize - at.y) / uSize * 2.0 - 1.0); }`);

/** Radians a second: outer ring, inner ring, marks. Then the light that runs round, and the glow. */
const PACE: Record<OrbitState, number[]> = {
  idle: [0, 0.5, 0.12, 0, 1],
  listening: [0.5, 1.9, 0.5, 0, 1.25],
  thinking: [0.9, 2.6, 0.9, 1, 1.1],
  working: [1.6, 3.4, 1.4, 1, 1.25],
  speaking: [0.25, 1.1, 0.3, 0, 1.15],
  permission: [0, 0.35, 0.1, 0, 1.4],
  reconnecting: [0, 0.6, 0.2, 1, 0.35],
  muted: [0, 0, 0, 0, 0.2],
  off: [0, 0, 0, 0, 0.12],
};
/** What the light in the middle is made of. Cyan is attention, amber waits for a yes. */
const CORE: Partial<Record<OrbitState, keyof Palette>> = {
  off: "steelMid",
  muted: "steelMid",
  reconnecting: "steelLight",
  permission: "warning",
};
export const coreOf = (state: OrbitState, c: Palette): string => c[CORE[state] ?? "accent"];
const SETTLED = [0, 0, 0, 0, 1];
/** At rest it lies the way it does in the logo. */
const REST = 0.5;
/** An orbit nobody is using settles down. It moves when something happens, not all day. */
const SETTLES = 4500;
const STEEL = {
  dark: { dark: [0.09, 0.1, 0.12], light: [0.86, 0.88, 0.92] },
  light: { dark: [0.2, 0.22, 0.26], light: [0.8, 0.83, 0.87] },
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** A phone that can't draw it smoothly gets the flat drawing, as long as the app is open. */
let slow = false;
const told = new Set<() => void>();
const giveUp = () => {
  slow = true;
  for (const l of told) l();
};
const listen = (l: () => void) => {
  told.add(l);
  return () => told.delete(l);
};
export const useFlat = () => useSyncExternalStore(listen, () => slow) || !orbit;
const TOO_SLOW = 70;
const TRIED = 40;

interface Shown {
  pace: number[];
  turn: number[];
  lean: number[];
  level: number;
  core: number[] | null;
}

/** Everything the drawing needs, moving on the UI thread. It stops by itself once nothing changes. */
export function useOrbit(state: OrbitState, level: number, size: number) {
  const c = useColors();
  const scheme = useScheme();
  const here = useIsFocused();
  // Nobody sees it move on a tab that is out of sight.
  const still = useReducedMotion() || !here;
  const goal = useSharedValue({ state, level, core: rgb(c.accent), scheme, until: 0 });
  const lean = useSharedValue([0, 0]);
  const shown = useSharedValue<Shown>({
    pace: PACE.idle,
    turn: [REST, 0.7, 0],
    lean: [0, 0],
    level: 0,
    core: null,
  });
  const asleep = useSharedValue(false);
  const tried = useSharedValue({ frames: 0, late: 0 });
  const uniforms = useSharedValue({
    uSize: size,
    uPixel: 2 / size,
    uTurn: [REST, 0.7, 0],
    uLean: [0, 0],
    uLevel: 0,
    uChase: 0,
    uGlow: scheme === "light" ? 0.45 : 1,
    uCore: rgb(coreOf(state, c)),
    uDark: STEEL[scheme].dark,
    uLight: STEEL[scheme].light,
  });
  const frame = useFrameCallback(({ timestamp, timeSincePreviousFrame }) => {
    "worklet";
    const { state: now, level: voice, core, scheme: day, until } = goal.get();
    const was = shown.get();
    const gap = timeSincePreviousFrame ?? 16;
    const { frames, late } = tried.get();
    if (frames < TRIED) {
      const so = { frames: frames + 1, late: late + (gap > TOO_SLOW ? 1 : 0) };
      tried.set(so);
      if (so.frames === TRIED && so.late > TRIED * 0.6) scheduleOnRN(giveUp);
    }
    const step = Math.min(gap / 1000, 0.05);
    const near = (from: number, to: number, speed: number) =>
      from + (to - from) * (still ? 1 : 1 - Math.exp(-speed * step));
    const resting = now === "off" || now === "muted" || (now === "idle" && Date.now() > until);
    const wanted = resting && now === "idle" ? SETTLED : PACE[now];
    const pace = was.pace.map((v, i) => near(v, wanted[i]!, 3));
    const turn = still ? was.turn : was.turn.map((v, i) => v + pace[i]! * step);
    // The outer ring finds its way back to the logo by the shorter side.
    if (now === "idle" || now === "off")
      turn[0] = near(turn[0]!, REST + Math.round((turn[0]! - REST) / Math.PI) * Math.PI, 2.2);
    const tilt = was.lean.map((v, i) => near(v, lean.get()[i]!, 6));
    const pulse = now === "speaking" && !still ? 0.35 + 0.35 * Math.sin(timestamp / 160) : voice;
    const next: Shown = {
      pace,
      turn,
      lean: tilt,
      level: near(was.level, pulse, 14),
      core: was.core ? was.core.map((v, i) => near(v, core[i]!, 5)) : core,
    };
    shown.set(next);
    uniforms.set({
      uSize: size,
      uPixel: 2 / size,
      uTurn: next.turn,
      uLean: next.lean,
      uLevel: next.level,
      uChase: pace[3]!,
      uGlow: pace[4]! * (day === "light" ? 0.45 : 1),
      uCore: next.core!,
      uDark: STEEL[day].dark,
      uLight: STEEL[day].light,
    });
    const busy =
      !resting ||
      Math.abs(pace[1]!) > 0.01 ||
      tilt.some((v, i) => Math.abs(v - lean.get()[i]!) > 0.004) ||
      next.core!.some((v, i) => Math.abs(v - core[i]!) > 0.004);
    if (!busy || still) asleep.set(true);
  }, false);
  // Worklets must not hold on to `frame` itself: that would freeze it.
  const rest = useCallback(() => frame.setActive(false), [frame]);
  useAnimatedReaction(
    () => asleep.get(),
    (now) => {
      if (now) scheduleOnRN(rest);
    },
  );
  const wake = useCallback(() => {
    asleep.set(false);
    frame.setActive(true);
  }, [asleep, frame]);
  const core = coreOf(state, c);
  useEffect(() => {
    goal.set({ state, level, core: rgb(core), scheme, until: Date.now() + SETTLES });
    wake();
  }, [goal, wake, state, level, core, scheme]);
  return { uniforms, lean, wake };
}

/** The large one leans the way the phone is held. */
export function useTilt(lean: SharedValue<number[]>, wake: () => void) {
  const { sensor } = useAnimatedSensor(SensorType.GRAVITY, { interval: 60 });
  useAnimatedReaction(
    () => [sensor.get().x / 9.8, sensor.get().y / 9.8 - 0.6],
    ([x, y]) => {
      const to = [Math.max(-0.5, Math.min(0.5, x! * 0.9)), Math.max(-0.4, Math.min(0.4, y! * 0.6))];
      const was = lean.get();
      if (Math.abs(to[0]! - was[0]!) + Math.abs(to[1]! - was[1]!) < 0.03) return;
      lean.set(to);
      scheduleOnRN(wake);
    },
  );
}
