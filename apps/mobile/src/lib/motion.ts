import {
  Easing,
  type EntryExitAnimationFunction,
  FadeIn,
  FadeOut,
  LinearTransition,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { motion } from "./theme";

/**
 * How things move. One idea everywhere: things come from somewhere and go back there.
 * Someone who asked Android for less motion gets the end of every move at once.
 */
export const EASE = Easing.bezier(0.2, 0, 0, 1);
export const LEAVE = Easing.bezier(0.4, 0, 1, 1);

export type Way = "next" | "back" | "in" | "out";

const move = (
  from: { opacity: number; transform: object[] },
  to: { opacity: number; transform: object[] },
  duration: number,
  easing: typeof EASE,
  delay = 0,
) => {
  "worklet";
  const go = <V>(value: V) => withDelay(delay, withTiming(value as number, { duration, easing }));
  return {
    initialValues: from,
    animations: {
      opacity: go(to.opacity),
      transform: to.transform.map((t) =>
        Object.fromEntries(Object.entries(t).map(([k, v]) => [k, go(v)])),
      ),
    },
  } as ReturnType<EntryExitAnimationFunction>;
};

/** A sub-tab comes from its own side, and something deeper comes up from below the surface. */
const comes = (x: number, y: number, scale: number, turn: number): EntryExitAnimationFunction => {
  return () => {
    "worklet";
    return move(
      {
        opacity: 0,
        transform: [
          { perspective: 900 },
          { translateX: x },
          { translateY: y },
          { rotateY: `${turn}deg` },
          { scale },
        ],
      },
      {
        opacity: 1,
        transform: [
          { perspective: 900 },
          { translateX: 0 },
          { translateY: 0 },
          { rotateY: "0deg" },
          { scale: 1 },
        ],
      },
      320,
      EASE,
    );
  };
};
export const COMES: Record<Way, EntryExitAnimationFunction> = {
  next: comes(48, 0, 1, 10),
  back: comes(-48, 0, 1, -10),
  in: comes(0, 30, 1.05, 0),
  out: comes(0, 0, 0.92, 0),
};
/** What makes room sinks into the table. */
export const SINKS: EntryExitAnimationFunction = () => {
  "worklet";
  return move(
    { opacity: 1, transform: [{ scale: 1 }] },
    { opacity: 0, transform: [{ scale: 0.95 }] },
    170,
    LEAVE,
  );
};

/** A row tips onto the plate, and tips off it when it's done. */
export const TIPS_IN: EntryExitAnimationFunction = () => {
  "worklet";
  return move(
    { opacity: 0, transform: [{ perspective: 700 }, { translateY: -14 }, { rotateX: "-32deg" }] },
    { opacity: 1, transform: [{ perspective: 700 }, { translateY: 0 }, { rotateX: "0deg" }] },
    340,
    EASE,
  );
};
export const TIPS_OUT: EntryExitAnimationFunction = () => {
  "worklet";
  return move(
    { opacity: 1, transform: [{ perspective: 700 }, { translateX: 0 }, { rotateX: "0deg" }] },
    { opacity: 0, transform: [{ perspective: 700 }, { translateX: 60 }, { rotateX: "24deg" }] },
    240,
    LEAVE,
  );
};

/** Short notes come up from the dock and drop back behind it. */
export const RISES: EntryExitAnimationFunction = () => {
  "worklet";
  return move(
    { opacity: 0, transform: [{ perspective: 700 }, { translateY: 40 }, { rotateX: "-30deg" }] },
    { opacity: 1, transform: [{ perspective: 700 }, { translateY: 0 }, { rotateX: "0deg" }] },
    360,
    EASE,
  );
};
export const DROPS: EntryExitAnimationFunction = () => {
  "worklet";
  return move(
    { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    { opacity: 0, transform: [{ translateY: 34 }, { scale: 0.92 }] },
    200,
    LEAVE,
  );
};

/** Something just said, from the side of whoever said it. */
const said = (x: number, turn: number): EntryExitAnimationFunction => {
  return () => {
    "worklet";
    return move(
      {
        opacity: 0,
        transform: [
          { perspective: 800 },
          { translateX: x },
          { translateY: 18 },
          { rotateY: `${turn}deg` },
        ],
      },
      {
        opacity: 1,
        transform: [
          { perspective: 800 },
          { translateX: 0 },
          { translateY: 0 },
          { rotateY: "0deg" },
        ],
      },
      360,
      EASE,
    );
  };
};
export const SAID = { mine: said(36, -14), hers: said(-20, 8) };
/** Cards are dealt one after another. */
export const dealt = (order: number): EntryExitAnimationFunction => {
  return () => {
    "worklet";
    return move(
      { opacity: 0, transform: [{ perspective: 800 }, { translateY: 26 }, { rotateX: "-38deg" }] },
      { opacity: 1, transform: [{ perspective: 800 }, { translateY: 0 }, { rotateX: "0deg" }] },
      380,
      EASE,
      90 * order + 80,
    );
  };
};

/** What was asked for, once it is here. */
export const ARRIVES = comes(0, 12, 1, 0);
export const APPEARS = FadeIn.duration(motion.base);
export const FADES = FadeOut.duration(motion.fast);
export const MAKES_ROOM = LinearTransition.duration(motion.base).easing(EASE);
