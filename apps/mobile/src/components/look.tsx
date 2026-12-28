import {
  Canvas,
  Circle,
  Group,
  Image,
  type SkImage,
  makeImageFromView,
} from "@shopify/react-native-skia";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Monitor, Moon, Sun } from "@/components/icons";
import { type Spot, spreadWith, useLook } from "@/lib/look";
import { EASE } from "@/lib/motion";
import { type ThemeChoice, motion, useColors, useDepth } from "@/lib/theme";
import { Tabs } from "./ui";

/**
 * Light and dark change places as a circle that grows from the switch: a picture of the old one
 * lies on top, and the hole in it gets larger.
 */
export function Spreading({ children }: { children: React.ReactNode }) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const all = useRef<ComponentRef<typeof View>>(null);
  const [old, setOld] = useState<{ image: SkImage; from: Spot; change: () => void } | null>(null);
  const hole = useSharedValue(0);
  useEffect(
    () =>
      spreadWith((change, from) => {
        if (still) return change();
        makeImageFromView(all as Parameters<typeof makeImageFromView>[0])
          .then((image) => (image ? setOld({ image, from, change }) : change()))
          .catch(change);
      }),
    [still],
  );
  useEffect(() => {
    if (!old) return;
    const { x, y } = old.from;
    const far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 40;
    hole.set(0);
    // The picture has to be up before anything under it changes.
    let frame = 0;
    const open = () =>
      hole.set(
        withTiming(far, { duration: 620, easing: EASE }, () => {
          scheduleOnRN(setOld, null);
        }),
      );
    const start = setTimeout(() => {
      old.change();
      // And the new one has to be drawn before anyone sees it.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(open);
      });
    }, 60);
    return () => {
      clearTimeout(start);
      cancelAnimationFrame(frame);
    };
  }, [old, hole, width, height]);
  return (
    <View style={styles.fill}>
      <View ref={all} collapsable={false} style={styles.fill}>
        {children}
      </View>
      {old && (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="auto">
          <Group layer>
            <Image image={old.image} x={0} y={0} width={width} height={height} fit="cover" />
            <Circle cx={old.from.x} cy={old.from.y} r={hole} blendMode="clear" />
          </Group>
        </Canvas>
      )}
    </View>
  );
}

/** One press: a lamp that is on or off. */
export function Lamp() {
  const c = useColors();
  const depth = useDepth();
  const { light, set } = useLook();
  const at = useSharedValue(light ? 1 : 0);
  useEffect(() => at.set(withTiming(light ? 1 : 0, { duration: motion.base })), [at, light]);
  const slides = useAnimatedStyle(() => ({ transform: [{ translateX: at.get() * 32 }] }));
  const key = depth.keys.raised;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={light ? "Switch to dark" : "Switch to light"}
      onPress={(e) =>
        set(light ? "dark" : "light", { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })
      }
      style={[styles.lamp, depth.well]}
    >
      <Moon size={14} color={c.textFaint} style={{ position: "absolute", left: 15 }} />
      <Sun size={14} color={c.textFaint} style={{ position: "absolute", right: 15 }} />
      <Animated.View
        style={[
          styles.bulb,
          { backgroundColor: key.base, backgroundImage: key.face, boxShadow: key.rim },
          slides,
        ]}
      >
        {light ? <Sun size={16} color={c.text} /> : <Moon size={16} color={c.text} />}
      </Animated.View>
    </Pressable>
  );
}

const LOOKS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Auto", icon: Monitor },
] as const;

export function LookPicker() {
  const { theme, set } = useLook();
  return <Tabs<ThemeChoice> label="Look" value={theme} onChange={set} options={LOOKS} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  lamp: { width: 80, height: 48, borderRadius: 24, justifyContent: "center" },
  bulb: {
    position: "absolute",
    left: 4,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});
