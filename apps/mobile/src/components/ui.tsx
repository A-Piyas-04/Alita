import type { LucideIcon } from "@/components/icons";
import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { FONTS, TOUCH, radius, type, useColors } from "@/lib/theme";
import { T, TONES, type Tone } from "./text";

export const Stack = ({ gap = 16, style, ...rest }: ViewProps & { gap?: number }) => (
  <View {...rest} style={[{ gap }, style]} />
);
/** Side by side, onto the next line when it doesn't fit. */
export const Wrap = ({ gap = 8, style, ...rest }: ViewProps & { gap?: number }) => (
  <View {...rest} style={[{ flexDirection: "row", flexWrap: "wrap", gap }, style]} />
);

export type Look = "primary" | "accent" | "quiet" | "bare" | "danger" | "review";
interface ButtonProps {
  children: string;
  onPress: () => void;
  look?: Look;
  small?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
  /** When the words alone don't say enough. */
  label?: string;
  style?: ViewStyle;
}

const INK: Record<Look, Tone> = {
  primary: "bg",
  accent: "onAccent",
  quiet: "text",
  bare: "muted",
  danger: "danger",
  review: "accent",
};

export function Button({
  children,
  onPress,
  look = "quiet",
  small,
  busy,
  disabled,
  icon: Icon,
  label,
  style,
}: ButtonProps) {
  const c = useColors();
  const off = disabled || busy;
  const fill = look === "primary" ? c.text : look === "accent" ? c.accent : undefined;
  const ink = INK[look];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { paddingHorizontal: small ? 14 : 20, borderColor: c.border },
        fill
          ? { backgroundColor: fill }
          : look === "bare"
            ? null
            : { borderWidth: StyleSheet.hairlineWidth * 2 },
        pressed && !fill && { backgroundColor: c.surfaceRaised },
        { opacity: off ? 0.5 : pressed && fill ? 0.85 : 1 },
        style,
      ]}
    >
      {Icon && <Icon size={18} color={c[TONES[ink]]} />}
      <T size="label" weight="500" tone={ink} style={{ flexShrink: 1, textAlign: "center" }}>
        {children}
      </T>
    </Pressable>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  size = 20,
  tone = "muted",
  filled,
  on,
  disabled,
  small,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  size?: number;
  tone?: Tone;
  filled?: boolean;
  /** For buttons that stay pressed. */
  on?: boolean;
  disabled?: boolean;
  /** Smaller to look at, just as easy to hit. */
  small?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), selected: on }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={small ? { top: 8, bottom: 8, left: 2, right: 2 } : undefined}
      style={({ pressed }) => [
        styles.icon,
        small && { width: 40, minHeight: 32, height: 32 },
        { backgroundColor: filled ? c.text : pressed || on ? c.surfaceRaised : undefined },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Icon size={size} color={c[TONES[tone]]} />
    </Pressable>
  );
}

// ---------------------------------------------------------------- fields
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <View>
      <T size="label" weight="500" style={{ marginBottom: 6 }}>
        {label}
      </T>
      {children}
      {(error ?? hint) && (
        <T size="caption" tone={error ? "danger" : "muted"} style={{ marginTop: 6 }}>
          {error ?? hint}
        </T>
      )}
    </View>
  );
}

export const useControl = () => {
  const c = useColors();
  return {
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: radius.control,
    minHeight: TOUCH,
    paddingHorizontal: 14,
  } as const;
};

export function Input({
  long,
  style,
  ...rest
}: TextInputProps & { long?: boolean; accessibilityLabel: string }) {
  const c = useColors();
  const control = useControl();
  const [here, setHere] = useState(false);
  return (
    <TextInput
      placeholderTextColor={c.textFaint}
      selectionColor={c.accent}
      cursorColor={c.text}
      maxFontSizeMultiplier={2}
      multiline={long}
      textAlignVertical={long ? "top" : "center"}
      {...rest}
      onFocus={(e) => {
        setHere(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setHere(false);
        rest.onBlur?.(e);
      }}
      style={[
        control,
        { color: c.text, fontFamily: FONTS["400"], fontSize: type.body[0], paddingVertical: 10 },
        long && { minHeight: 96 },
        here && { borderColor: c.textFaint },
        style,
      ]}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={[styles.switch, disabled && { opacity: 0.5 }]}
    >
      <View
        style={[
          styles.track,
          checked
            ? { backgroundColor: c.text, borderColor: c.text, alignItems: "flex-end" }
            : { borderColor: c.textFaint },
        ]}
      >
        <View style={[styles.thumb, { backgroundColor: checked ? c.bg : c.textFaint }]} />
      </View>
    </Pressable>
  );
}

/** A switch with its words. The whole row is read out as one thing. */
export const Toggle = ({
  label,
  hint,
  on,
  set,
  ruled,
}: {
  label: string;
  hint?: string;
  on: boolean;
  set: (on: boolean) => void;
  ruled?: boolean;
}) => {
  const c = useColors();
  return (
    <View
      style={[
        styles.toggle,
        ruled && { borderBottomWidth: 1, borderColor: c.border, minHeight: 64 },
      ]}
    >
      <View style={{ flex: 1 }}>
        <T>{label}</T>
        {hint && (
          <T size="label" tone="muted">
            {hint}
          </T>
        )}
      </View>
      <Switch label={label} checked={on} onChange={set} />
    </View>
  );
};

export function Tabs<V extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: V;
  onChange: (value: V) => void;
  options: readonly { value: V; label: string; count?: number }[];
}) {
  const c = useColors();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 4 }}
    >
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => onChange(o.value)}
          style={[styles.tab, o.value === value && { backgroundColor: c.surfaceRaised }]}
        >
          <T size="label" weight="500" tone={o.value === value ? "text" : "muted"}>
            {o.label}
          </T>
          {!!o.count && (
            <T size="caption" tone="muted" num>
              {o.count}
            </T>
          )}
        </Pressable>
      ))}
    </ScrollView>
  );
}

// ---------------------------------------------------------------- lists and sections
/** Rows between thin lines. */
export function List({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <View style={{ borderTopWidth: 1, borderColor: c.border }}>{children}</View>;
}
export function Item({ style, ...rest }: ViewProps) {
  const c = useColors();
  return <View {...rest} style={[{ borderBottomWidth: 1, borderColor: c.border }, style]} />;
}
/** A row that opens something. */
export function RowButton({
  children,
  onPress,
  label,
  style,
}: {
  children: React.ReactNode;
  onPress: () => void;
  label?: string;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }, style]}
    >
      {children}
    </Pressable>
  );
}

export const Section = ({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) => (
  <View>
    <View style={styles.sectionHead}>
      <T size="heading" accessibilityRole="header" style={{ flexShrink: 1 }}>
        {title}
      </T>
      {action}
    </View>
    {children}
  </View>
);

export const Empty = ({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) => (
  <View style={{ paddingVertical: 20, gap: 16, alignItems: "flex-start" }}>
    <T tone="muted">{children}</T>
    {action}
  </View>
);

/** Placeholder lines while something loads. Read out once, not line by line. */
export function Loading({ lines = 4, label = "Loading" }: { lines?: number; label?: string }) {
  const c = useColors();
  const still = useReducedMotion();
  const glow = useSharedValue(1);
  useEffect(() => {
    if (!still) glow.set(withRepeat(withTiming(0.45, { duration: 900 }), -1, true));
  }, [glow, still]);
  const style = useAnimatedStyle(() => ({ opacity: glow.get() }));
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[{ gap: 16, paddingVertical: 8 }, style]}
    >
      {Array.from({ length: lines }, (_, i) => (
        <View key={i} style={{ gap: 8 }}>
          <View
            style={{
              height: 16,
              borderRadius: 4,
              backgroundColor: c.border,
              width: `${70 - (i % 3) * 14}%`,
            }}
          />
          <View
            style={{
              height: 12,
              borderRadius: 4,
              backgroundColor: c.surfaceRaised,
              width: `${46 - (i % 2) * 12}%`,
            }}
          />
        </View>
      ))}
    </Animated.View>
  );
}

/** Words that appear on their own. Screen readers say them. */
export const Alert = ({ children, tone = "danger" }: { children: string; tone?: Tone }) => (
  <T size="label" tone={tone} accessibilityLiveRegion="polite">
    {children}
  </T>
);

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH,
    borderRadius: radius.control,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 8,
  },
  icon: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: radius.control,
    alignItems: "center",
    justifyContent: "center",
  },
  switch: { minHeight: TOUCH, minWidth: TOUCH, alignItems: "flex-end", justifyContent: "center" },
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    padding: 3,
    justifyContent: "center",
  },
  thumb: { width: 18, height: 18, borderRadius: 9 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 4 },
  tab: {
    minHeight: TOUCH,
    borderRadius: radius.control,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  row: { minHeight: 56, paddingVertical: 12, justifyContent: "center" },
  sectionHead: {
    minHeight: 40,
    marginBottom: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
});
