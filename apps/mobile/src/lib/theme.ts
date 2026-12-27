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

export const space = tokens.space;
export const radius = tokens.radius;
export const TOUCH = tokens.touchTarget;
