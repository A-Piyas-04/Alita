import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { Appearance } from "react-native";
import { useMe } from "./data";
import { createStored } from "./stored";
import { type ThemeChoice, useColors, useScheme } from "./theme";
import { useSave } from "./save";

/** The last known choice, so the app doesn't open in the wrong one while the profile loads. */
export const look = createStored<ThemeChoice>("theme", "dark");

/** Keyboards, date pickers and the space behind the app follow the same choice. */
export function useSystemLook() {
  const choice = look.useValue();
  const { bg } = useColors();
  useEffect(() => {
    Appearance.setColorScheme(choice === "system" ? "unspecified" : choice);
  }, [choice]);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(bg);
  }, [bg]);
}

export interface Spot {
  x: number;
  y: number;
}
type Spread = (change: () => void, from: Spot) => void;
let spread: Spread = (change) => change();
/** Whoever can draw the change says so here. Until then it just happens. */
export const spreadWith = (how: Spread) => {
  spread = how;
  return () => {
    spread = (change) => change();
  };
};

export function useLook() {
  const theme = useMe().data?.theme ?? look.read();
  const { mutate } = useSave();
  const set = (to: ThemeChoice, from: Spot) => {
    if (to === theme) return;
    spread(() => {
      look.write(to);
      mutate({ theme: to });
    }, from);
  };
  return { theme, light: useScheme() === "light", set };
}
