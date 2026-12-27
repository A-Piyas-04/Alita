import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { Appearance } from "react-native";
import { createStored } from "./stored";
import { type ThemeChoice, useColors } from "./theme";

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
