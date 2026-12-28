import { ChevronDown, ChevronUp, type LucideIcon } from "@/components/icons";
import { useEffect, useState } from "react";
import {
  type LayoutRectangle,
  Pressable,
  type PressableProps,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import Animated, {
  LayoutAnimationConfig,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { COMES, EASE, FADES, MAKES_ROOM, SINKS, TIPS_IN, TIPS_OUT, type Way } from "@/lib/motion";
import { FONTS, type KeyKind, TOUCH, motion, radius, type, useColors, useDepth } from "@/lib/theme";
import { T, TONES, type Tone } from "./text";

export const Stack = ({ gap = 16, style, ...rest }: ViewProps & { gap?: number }) => (
  <View {...rest} style={[{ gap }, style]} />
);
/** Side by side, onto the next line when it doesn't fit. */
export const Wrap = ({ gap = 8, style, ...rest }: ViewProps & { gap?: number }) => (
  <View {...rest} style={[{ flexDirection: "row", flexWrap: "wrap", gap }, style]} />
);

// ---------------------------------------------------------------- what can be pressed
/** It has a side you can see. Pressing it takes the side away. */
export function Key({
  children,
  kind = "raised",
  deep = 3,
  round = radius.control,
  face,
  style,
  disabled,
  ...rest
}: Omit<PressableProps, "style" | "children"> & {
  children: React.ReactNode;
  kind?: KeyKind;
  deep?: number;
  round?: number;
  /** How what's on the key is laid out. */
  face?: ViewStyle;
  style?: ViewStyle;
}) {
  const c = useColors();
  const key = useDepth().keys[kind];
  const down = useSharedValue(0);
  const press = (to: number) => down.set(withTiming(to, { duration: 90, easing: EASE }));
  const sinks = useAnimatedStyle(() => ({
    transform: [{ translateY: down.get() * (deep - 0.5) }],
  }));
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      disabled={disabled}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      style={[{ paddingBottom: deep }, style, disabled && { opacity: 0.5 }]}
    >
      <View
        style={[
          StyleSheet.absoluteFill,
          { top: deep + 4, borderRadius: round, backgroundColor: key.side },
          { boxShadow: `0 3px 7px ${c.shadow}` },
        ]}
      />
      <Animated.View
        style={[
          { borderRadius: round, backgroundColor: key.base },
          { backgroundImage: key.face, boxShadow: key.rim },
          face,
          sinks,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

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
  /** Only the icon shows. The words are still read out. */
  short?: boolean;
  /** For buttons that stay pressed. */
  on?: boolean;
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
  short,
  on,
  style,
}: ButtonProps) {
  const c = useColors();
  const off = Boolean(disabled || busy);
  const ink = INK[look];
  const said = {
    accessibilityLabel: label ?? children,
    accessibilityState: { disabled: off, busy: Boolean(busy), selected: on },
    disabled: off,
    onPress,
  };
  const words = (
    <>
      {Icon && <Icon size={18} color={c[TONES[ink]]} />}
      {!short && (
        <T size="label" weight="500" tone={ink} style={{ flexShrink: 1, textAlign: "center" }}>
          {children}
        </T>
      )}
    </>
  );
  const room = { paddingHorizontal: small ? 14 : 20 };
  if (look === "bare")
    return (
      <Pressable
        accessibilityRole="button"
        {...said}
        style={({ pressed }) => [
          styles.button,
          styles.bare,
          room,
          { opacity: off ? 0.5 : pressed ? 0.6 : 1 },
          style,
        ]}
      >
        {words}
      </Pressable>
    );
  return (
    <Key
      {...said}
      kind={look === "primary" ? "ink" : look === "accent" ? "accent" : "raised"}
      face={{ ...styles.button, ...room }}
      style={style}
    >
      {words}
    </Key>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  size = 20,
  tone = "muted",
  filled,
  disabled,
  small,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  size?: number;
  tone?: Tone;
  filled?: boolean;
  disabled?: boolean;
  /** Smaller to look at, just as easy to hit. */
  small?: boolean;
}) {
  const c = useColors();
  const depth = useDepth();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={small ? { top: 8, bottom: 8, left: 2, right: 2 } : undefined}
      style={({ pressed }) => [
        styles.icon,
        small && { width: 40, minHeight: 32, height: 32 },
        filled && { backgroundColor: c.text },
        !filled && pressed && depth.well,
        disabled && { opacity: 0.4 },
        { transform: [{ scale: pressed ? 0.92 : 1 }] },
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

export const useControl = () => ({
  ...useDepth().well,
  borderRadius: radius.control,
  minHeight: TOUCH,
  paddingHorizontal: 14,
});

export function Input({
  long,
  style,
  ...rest
}: TextInputProps & { long?: boolean; accessibilityLabel: string }) {
  const c = useColors();
  const control = useControl();
  const { lit } = useDepth();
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
        here && lit,
        style,
      ]}
    />
  );
}

/** A key that slides in a groove. */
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
  const depth = useDepth();
  const at = useSharedValue(checked ? 1 : 0);
  useEffect(
    () => at.set(withTiming(checked ? 1 : 0, { duration: 220, easing: EASE })),
    [at, checked],
  );
  const [off, on] = [c.well, c.text];
  const groove = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(at.get(), [0, 1], [off, on]),
  }));
  const slides = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * SLIDE }] }));
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={[styles.switch, disabled && { opacity: 0.5 }]}
    >
      <Animated.View style={[styles.track, depth.well, groove]}>
        <Animated.View
          style={[
            styles.thumb,
            { backgroundColor: checked ? c.bg : c.textMuted },
            { boxShadow: `inset 0 1px 0 ${c.edge}, 0 2px 3px ${c.shadow}` },
            slides,
          ]}
        />
      </Animated.View>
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

/** Side by side in a groove, with one key that slides to the one that's open. */
export function Tabs<V extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: V;
  onChange: (value: V, at: { x: number; y: number }) => void;
  options: readonly { value: V; label: string; count?: number; icon?: LucideIcon }[];
}) {
  const c = useColors();
  const depth = useDepth();
  const [places, setPlaces] = useState<Partial<Record<V, LayoutRectangle>>>({});
  const place = places[value];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{ flexGrow: 0, marginHorizontal: -4 }}
      contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: 2 }}
    >
      <View style={[styles.tabs, depth.well]}>
        {place && <Thumb place={place} />}
        {options.map(({ icon: Icon, ...o }) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onLayout={(e) => {
                const { layout } = e.nativeEvent;
                setPlaces((all) => ({ ...all, [o.value]: layout }));
              }}
              onPress={(e) => onChange(o.value, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}
              style={styles.tab}
            >
              {Icon && <Icon size={16} color={on ? c.text : c.textMuted} />}
              <T size="label" weight="500" tone={on ? "text" : "muted"}>
                {o.label}
              </T>
              {!!o.count && (
                <T size="caption" tone="muted" num>
                  {o.count}
                </T>
              )}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** The key under what's chosen. It slides there. */
export function Thumb({
  place,
  round = radius.control - 2,
  kind = "raised",
}: {
  place: LayoutRectangle;
  round?: number;
  kind?: KeyKind;
}) {
  const c = useColors();
  const key = useDepth().keys[kind];
  const x = useSharedValue(place.x);
  const width = useSharedValue(place.width);
  useEffect(() => {
    const how = { duration: motion.base, easing: EASE };
    x.set(withTiming(place.x, how));
    width.set(withTiming(place.width, how));
  }, [x, width, place.x, place.width]);
  const slides = useAnimatedStyle(() => ({
    width: width.get(),
    transform: [{ translateX: x.get() }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: "absolute", left: 0, top: place.y, height: place.height, borderRadius: round },
        { backgroundColor: key.base, backgroundImage: key.face },
        { boxShadow: `${key.rim}, 0 2px 0 ${key.side}, 0 4px 6px ${c.shadow}` },
        slides,
      ]}
    />
  );
}

/** What changes inside a page. The new one comes from its own side, the old one sinks. */
export function Swap({
  id,
  order = 0,
  children,
  style,
}: {
  id: string;
  order?: number;
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const [now, setNow] = useState<{ id: string; order: number; way: Way | null }>({
    id,
    order,
    way: null,
  });
  if (now.id !== id) setNow({ id, order, way: order >= now.order ? "next" : "back" });
  return (
    <Animated.View
      key={now.id}
      entering={now.way ? COMES[now.way] : undefined}
      exiting={SINKS}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

// ---------------------------------------------------------------- lists and sections
/** Rows on one plate, with a groove between them. They arrive, leave and make room visibly. */
export function List({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View layout={MAKES_ROOM} style={[useDepth().plate, styles.list, style]}>
        <View style={styles.rows}>{children}</View>
      </Animated.View>
    </LayoutAnimationConfig>
  );
}
export function Item({ style, ...rest }: ViewProps) {
  const c = useColors();
  return (
    <Animated.View
      {...rest}
      entering={TIPS_IN}
      exiting={TIPS_OUT}
      layout={MAKES_ROOM}
      style={[{ borderTopWidth: 1, borderColor: `${c.border}B3` }, style]}
    />
  );
}
/** One piece lying on the table. */
export const Plate = ({ style, ...rest }: ViewProps) => (
  <View {...rest} style={[useDepth().plate, styles.plate, style]} />
);
/** Opens in place. For what is worth having near, but not in sight. */
export const Fold = ({ open, children }: { open: boolean; children: React.ReactNode }) =>
  open && (
    <Animated.View entering={TIPS_IN} exiting={FADES}>
      {children}
    </Animated.View>
  );
/** For what most people never need. It opens in place. */
export function More({
  label = "More details",
  open: start = false,
  children,
}: {
  label?: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  const c = useColors();
  const [open, setOpen] = useState(start);
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.more}
      >
        <T size="label" weight="500" tone="muted">
          {label}
        </T>
        <Icon size={16} color={c.textMuted} />
      </Pressable>
      {open && <View style={{ gap: 16, paddingTop: 4 }}>{children}</View>}
    </View>
  );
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

/** How far a switch slides. */
const SLIDE = 18;

const styles = StyleSheet.create({
  more: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: 6 },
  button: {
    minHeight: TOUCH,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 8,
  },
  bare: { borderRadius: radius.control },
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
    padding: 3,
    justifyContent: "center",
  },
  thumb: { width: 20, height: 20, borderRadius: 10 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 16, paddingVertical: 4 },
  tabs: { flexDirection: "row", borderRadius: radius.control + 3, padding: 4 },
  tab: {
    minHeight: TOUCH - 6,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  plate: { borderRadius: radius.card, padding: 20 },
  list: { borderRadius: radius.card, paddingHorizontal: 16, overflow: "hidden" },
  // Hides the line above the first row.
  rows: { marginTop: -1 },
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
