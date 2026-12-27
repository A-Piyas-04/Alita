import { useEffect } from "react";
import { Pressable, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Ellipse, G } from "react-native-svg";
import { motion, useColors } from "@/lib/theme";

export type OrbitState = "idle" | "listening" | "thinking" | "speaking" | "off";

const MovingEllipse = Animated.createAnimatedComponent(Ellipse);
const MovingCircle = Animated.createAnimatedComponent(Circle);
const RING = { cx: 32, cy: 32, rx: 28, ry: 13 } as const;
/** Once round the ring, by Ramanujan's approximation. */
const ROUND =
  Math.PI *
  (3 * (RING.rx + RING.ry) - Math.sqrt((3 * RING.rx + RING.ry) * (RING.rx + 3 * RING.ry)));
const POINT = 7;

/** The logo's point of light and its tilted ring. The only thing in the app that moves by itself. */
export function Orbit({
  state,
  level = 0,
  size = 64,
}: {
  state: OrbitState;
  level?: number;
  size?: number;
}) {
  const c = useColors();
  const still = useReducedMotion();
  const travel = useSharedValue(0);
  const pulse = useSharedValue(0);
  const voice = useSharedValue(0);
  const fade = useSharedValue(1);

  useEffect(() => {
    voice.set(withTiming(state === "listening" ? level : 0, { duration: 100 }));
  }, [voice, state, level]);
  useEffect(() => {
    for (const v of [travel, pulse, fade]) cancelAnimation(v);
    travel.set(0);
    pulse.set(0);
    fade.set(1);
    const busy = state === "thinking" || state === "speaking" || state === "listening";
    // Without motion the same states show as a slow change of light.
    if (still && busy) fade.set(withRepeat(withTiming(0.45, { duration: 1200 }), -1, true));
    else if (state === "thinking")
      travel.set(withRepeat(withTiming(1, { duration: motion.orbit, easing: Easing.linear }), -1));
    else if (state === "speaking")
      pulse.set(withRepeat(withTiming(1, { duration: 700 }), -1, true));
  }, [state, still, travel, pulse, fade]);

  const light = useAnimatedProps(() => ({
    strokeDashoffset: -travel.get() * ROUND,
    opacity: state === "thinking" ? fade.get() : 0,
  }));
  const point = useAnimatedProps(() => ({
    r: POINT * (1 + (still ? 0 : voice.get() * 0.6 + pulse.get() * 0.25)),
    opacity: state === "thinking" ? 1 : fade.get(),
  }));
  const listening = state === "listening";
  return (
    <Svg viewBox="0 0 64 64" width={size} height={size} accessible={false}>
      <G rotation={-24} origin="32, 32">
        <Ellipse
          {...RING}
          fill="none"
          strokeWidth={2}
          stroke={listening ? c.steelLight : c.steelMid}
          opacity={listening ? 1 : 0.7}
        />
        <MovingEllipse
          {...RING}
          animatedProps={light}
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
          stroke={c.accent}
          strokeDasharray={[ROUND * 0.22, ROUND * 0.78]}
        />
      </G>
      <MovingCircle
        cx={32}
        cy={32}
        animatedProps={point}
        fill={state === "off" ? c.steelMid : c.accent}
      />
    </Svg>
  );
}

export const OrbitButton = ({
  label,
  onPress,
  disabled,
  style,
  ...orbit
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  style?: ViewStyle;
  state: OrbitState;
  level?: number;
  size?: number;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: Boolean(disabled) }}
    disabled={disabled}
    onPress={onPress}
    style={[{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }, style]}
  >
    <Orbit {...orbit} />
  </Pressable>
);
