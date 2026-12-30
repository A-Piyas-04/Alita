import { useFocusEffect } from "expo-router";
import { type RefObject, useCallback, useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";

type To = "down" | "up" | "top" | "bottom";
interface Scrolls {
  scrollTo: (to: { y: number; animated: boolean }) => void;
}
let current: ((to: To) => void) | null = null;

/** "Scroll down", said out loud. False when there is nothing here that scrolls. */
export function scroll(to: To): boolean {
  current?.(to);
  return current !== null;
}

/** Lets a screen be scrolled by voice while it is the one in front. */
export function useScrolledByVoice(view: RefObject<Scrolls | null>) {
  const at = useRef({ y: 0, height: 0, all: 0 });
  useFocusEffect(
    useCallback(() => {
      const run = (to: To) => {
        const { y, height, all } = at.current;
        const end = Math.max(0, all - height);
        const goal = { top: 0, bottom: end, down: y + height * 0.8, up: y - height * 0.8 }[to];
        view.current?.scrollTo({ y: Math.min(end, Math.max(0, goal)), animated: true });
      };
      current = run;
      return () => {
        if (current === run) current = null;
      };
    }, [view]),
  );
  return useCallback(({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    at.current = {
      y: e.contentOffset.y,
      height: e.layoutMeasurement.height,
      all: e.contentSize.height,
    };
  }, []);
}
