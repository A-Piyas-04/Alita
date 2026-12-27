import { type Palette, tokens } from "@alita/tokens";
import { createContext, use } from "react";
import { useColorScheme } from "react-native";

export type ThemeChoice = "dark" | "light" | "system";
export const ThemeContext = createContext<ThemeChoice>("dark");

export function useScheme(): "dark" | "light" {
  const choice = use(ThemeContext);
  const system = useColorScheme();
  return choice === "system" ? (system === "light" ? "light" : "dark") : choice;
}
export const useColors = (): Palette => tokens.color[useScheme()];

export const { type, radius, motion } = tokens;
export const TOUCH = tokens.touchTarget;

/** Android has no weight for a loaded font, so every weight is a family of its own. */
export const FONTS = {
  "400": "Inter_400Regular",
  "500": "Inter_500Medium",
  "600": "Inter_600SemiBold",
  display: "Montserrat_600SemiBold",
} as const;
