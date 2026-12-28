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
/** What the dock covers at the end of a screen, above the phone's own bar. */
export const DOCK = 92;

/** Android has no weight for a loaded font, so every weight is a family of its own. */
export const FONTS = {
  "400": "Inter_400Regular",
  "500": "Inter_500Medium",
  "600": "Inter_600SemiBold",
  display: "Montserrat_600SemiBold",
} as const;

const part = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
/** A step from one solid colour towards another. */
export const mix = (from: string, to: string, amount: number) =>
  `#${[1, 3, 5]
    .map((at) => Math.round(part(from, at) * (1 - amount) + part(to, at) * amount))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;

/**
 * Four heights and no others. A well is cut into the table, a plate lies on it, a key can be
 * pressed, and what floats is on its way. The light is always upper left.
 */
const depthOf = (c: Palette) => ({
  well: {
    backgroundColor: c.well,
    boxShadow: `inset 0 2px 5px ${c.shadow}, inset 0 0 0 1px ${c.border}8C, 0 1px 0 ${c.edge}`,
  },
  /** A well you are writing in. */
  lit: {
    backgroundColor: c.well,
    boxShadow: `inset 0 2px 5px ${c.shadow}, inset 0 0 0 1.5px ${c.textFaint}, 0 1px 0 ${c.edge}`,
  },
  plate: {
    backgroundColor: c.surface,
    backgroundImage: `linear-gradient(168deg, ${mix(c.surface, c.surfaceRaised, 0.55)}, ${c.surface} 42%)`,
    boxShadow: `inset 0 1px 0 ${c.edge}, inset 0 0 0 1px ${c.border}99, 0 1px 2px ${c.shadow}, 0 12px 24px -14px ${c.shadow}`,
  },
  float: {
    backgroundColor: c.surface,
    backgroundImage: `linear-gradient(168deg, ${c.surfaceRaised}, ${c.surface} 55%)`,
    boxShadow: `inset 0 1px 0 ${c.edge}, inset 0 0 0 1px ${c.border}, 0 4px 10px -2px ${c.shadow}, 0 24px 48px -14px ${c.shadow}`,
  },
  keys: {
    raised: {
      face: `linear-gradient(180deg, ${mix(c.surfaceRaised, "#ffffff", 0.1)}, ${c.surfaceRaised} 65%)`,
      base: c.surfaceRaised,
      rim: `inset 0 1px 0 ${c.edge}, inset 0 0 0 1px ${c.border}BF`,
      side: c.side,
    },
    ink: {
      face: `linear-gradient(180deg, ${c.text}, ${mix(c.text, c.bg, 0.12)})`,
      base: c.text,
      rim: `inset 0 1px 0 ${c.edge}`,
      side: mix(c.bg, c.text, 0.45),
    },
    accent: {
      face: `linear-gradient(180deg, ${c.accent}, ${mix(c.accent, "#000000", 0.14)})`,
      base: c.accent,
      rim: `inset 0 1px 0 ${c.edge}`,
      side: mix(c.accent, "#000000", 0.55),
    },
  },
});
const DEPTH = { dark: depthOf(tokens.color.dark), light: depthOf(tokens.color.light) };
export const useDepth = () => DEPTH[useScheme()];
export type KeyKind = keyof (typeof DEPTH)["dark"]["keys"];
