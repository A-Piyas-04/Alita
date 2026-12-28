import {
  Canvas,
  Circle,
  Fill,
  RadialGradient,
  Shader,
  SweepGradient,
  vec,
} from "@shopify/react-native-skia";
import { useIsFocused } from "expo-router";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import Svg, { Circle as Point, Ellipse, G } from "react-native-svg";
import { type OrbitState, orbit, useFlat, useOrbit, useTilt } from "@/lib/orbit";
import { useColors, useDepth } from "@/lib/theme";

export type { OrbitState };
interface OrbitProps {
  state: OrbitState;
  level?: number;
  size?: number;
  /** Leans the way the phone is held. For the large one only. */
  follow?: boolean;
}

/** The logo's point of light in its rings, as a thing you could pick up. */
export function Orbit({ state, level = 0, size = 64, follow }: OrbitProps) {
  const flat = useFlat();
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      {flat ? (
        <Flat state={state} level={level} size={size} />
      ) : (
        <Solid state={state} level={level} size={size} follow={follow} />
      )}
    </View>
  );
}

function Solid({ state, level, size, follow }: OrbitProps & { level: number; size: number }) {
  const { uniforms, lean, wake } = useOrbit(state, level, size);
  const here = useIsFocused();
  const still = useReducedMotion();
  return (
    <>
      <Canvas style={StyleSheet.absoluteFill}>
        <Fill>
          <Shader source={orbit!} uniforms={uniforms} />
        </Fill>
      </Canvas>
      {follow && here && !still && <Tilt lean={lean} wake={wake} />}
    </>
  );
}

function Tilt(props: { lean: SharedValue<number[]>; wake: () => void }) {
  useTilt(props.lean, props.wake);
  return null;
}

/** For phones that can't draw the real one. */
function Flat({ state, level = 0, size }: OrbitProps) {
  const c = useColors();
  const busy = state === "listening" || state === "thinking" || state === "speaking";
  return (
    <Svg viewBox="0 0 64 64" width={size} height={size}>
      <G rotation={-24} origin="32, 32">
        <Ellipse
          cx={32}
          cy={32}
          rx={28}
          ry={13}
          fill="none"
          strokeWidth={2}
          stroke={state === "thinking" ? c.accent : busy ? c.steelLight : c.steelMid}
        />
      </G>
      <Point
        cx={32}
        cy={32}
        r={7 * (1 + level * 0.6)}
        fill={state === "off" ? c.steelMid : c.accent}
      />
    </Svg>
  );
}

const RINGS = 60;
/** Turned metal, the way a lathe leaves it. The Orbit rests in the middle. */
function Dial({ size }: { size: number }) {
  const c = useColors();
  const middle = vec(size / 2, size / 2);
  const r = size / 2;
  const clear = `${c.shadow.slice(0, 7)}00`;
  const grooves = Array.from({ length: RINGS }, (_, i) => (i % 2 ? "transparent" : c.edge));
  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <Circle c={middle} r={r}>
        <SweepGradient
          c={middle}
          colors={[
            c.surface,
            c.border,
            c.surface,
            c.surfaceRaised,
            c.surface,
            c.border,
            c.surface,
            c.surfaceRaised,
            c.surface,
          ]}
          positions={[0, 0.09, 0.21, 0.34, 0.47, 0.59, 0.71, 0.84, 1]}
        />
      </Circle>
      <Circle c={middle} r={r} opacity={0.55}>
        <RadialGradient c={middle} r={r} colors={grooves} />
      </Circle>
      <Circle c={middle} r={r}>
        <RadialGradient
          c={middle}
          r={r * 1.02}
          colors={[clear, clear, c.shadow]}
          positions={[0, 0.6, 1]}
        />
      </Circle>
    </Canvas>
  );
}

const SPRING = { damping: 14, stiffness: 320, mass: 0.7 };

export function OrbitButton({
  label,
  onPress,
  disabled,
  dial,
  style,
  ...drawing
}: OrbitProps & {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** The width of the dial it rests in. */
  dial?: number;
  style?: ViewStyle;
}) {
  const c = useColors();
  const depth = useDepth();
  const down = useSharedValue(1);
  const sinks = useAnimatedStyle(() => ({ transform: [{ scale: down.get() }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => down.set(withSpring(0.9, SPRING))}
      onPressOut={() => down.set(withSpring(1, SPRING))}
      style={[
        styles.button,
        dial !== undefined && [
          depth.plate,
          {
            width: dial + 12,
            height: dial + 12,
            borderRadius: dial,
            borderWidth: 1,
            borderColor: c.border,
          },
        ],
        style,
      ]}
    >
      {dial !== undefined && (
        <View style={{ position: "absolute", width: dial, height: dial }}>
          <Dial size={dial} />
        </View>
      )}
      <Animated.View style={sinks}>
        <Orbit {...drawing} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
});
