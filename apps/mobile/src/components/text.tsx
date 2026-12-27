import type { Palette } from "@alita/tokens";
import { Text, type TextProps, type TextStyle } from "react-native";
import { FONTS, type, useColors } from "@/lib/theme";

export type Tone = "text" | "muted" | "faint" | "accent" | "danger" | "warning" | "bg" | "onAccent";
export const TONES: Record<Tone, keyof Palette> = {
  text: "text",
  muted: "textMuted",
  faint: "textFaint",
  accent: "accent",
  danger: "danger",
  warning: "warning",
  bg: "bg",
  onAccent: "onAccent",
};

export interface TProps extends TextProps {
  size?: keyof typeof type;
  tone?: Tone;
  weight?: "400" | "500" | "600";
  display?: boolean;
  /** Times, counts and durations line up. */
  num?: boolean;
  struck?: boolean;
}

/** All text in the app. It grows with the phone's font size, the largest styles a little less. */
export function T({
  size = "body",
  tone = "text",
  weight,
  display,
  num,
  struck,
  style,
  ...rest
}: TProps) {
  const colors = useColors();
  const [fontSize, lineHeight, normal] = type[size];
  const face = weight ?? (size === "label" ? "400" : (String(normal) as "400" | "600"));
  const base: TextStyle = {
    color: colors[TONES[tone]],
    fontFamily: display ? FONTS.display : FONTS[face],
    fontSize,
    lineHeight,
    ...(num ? { fontVariant: ["tabular-nums"] } : null),
    ...(struck ? { textDecorationLine: "line-through" } : null),
  };
  return (
    <Text
      maxFontSizeMultiplier={size === "hero" || size === "title" ? 1.5 : 2}
      {...rest}
      style={[base, style]}
    />
  );
}
