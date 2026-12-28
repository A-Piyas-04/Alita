import type { BottomTabBarProps } from "expo-router/js-tabs";
import { useEffect, useState } from "react";
import { Keyboard, type LayoutRectangle, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays, Compass, LayoutGrid, type LucideIcon, Sun } from "@/components/icons";
import { EASE } from "@/lib/motion";
import { useOnline } from "@/lib/online";
import { FONTS, motion, type, useColors, useDepth } from "@/lib/theme";
import { Orbit } from "./orbit";
import { useUsage } from "./status";

/** Two on each side of the Orbit, which opens the chat. */
export const TABS: { name: string; title: string; icon: LucideIcon | null }[] = [
  { name: "today", title: "Today", icon: Sun },
  { name: "planner", title: "Planner", icon: CalendarDays },
  { name: "chat", title: "Chat", icon: null },
  { name: "life", title: "Life", icon: Compass },
  { name: "profile", title: "More", icon: LayoutGrid },
];
const PILL = { width: 52, height: 32 };

/** The composer sits on the keyboard, not on the dock. */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = [
      Keyboard.addListener("keyboardDidShow", () => setOpen(true)),
      Keyboard.addListener("keyboardDidHide", () => setOpen(false)),
    ];
    return () => on.forEach((l) => l.remove());
  }, []);
  return open;
}

/** Always in reach, and floating a little above everything else. */
export function Dock({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const c = useColors();
  const { float } = useDepth();
  const { bottom } = useSafeAreaInsets();
  const away = useKeyboardOpen();
  const [places, setPlaces] = useState<Record<string, LayoutRectangle>>({});
  const down = useSharedValue(0);
  useEffect(
    () => down.set(withTiming(away ? 1 : 0, { duration: motion.base, easing: EASE })),
    [down, away],
  );
  const hides = useAnimatedStyle(() => ({
    opacity: 1 - down.get(),
    transform: [{ translateY: down.get() * 120 }],
  }));
  const current = state.routes[state.index]!.name;
  return (
    <Animated.View
      pointerEvents={away ? "none" : "box-none"}
      style={[styles.place, { paddingBottom: bottom + 10 }, hides]}
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundImage: `linear-gradient(${c.bg}00, ${c.bg}E6 62%, ${c.bg})` },
        ]}
      />
      <View style={[float, styles.dock]} accessibilityRole="tablist">
        {places[current] && current !== "chat" && <Pill place={places[current]} />}
        {TABS.map((t) => {
          const route = state.routes.find((r) => r.name === t.name)!;
          const on = current === t.name;
          const go = () => {
            const event = emitter.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });
            if (!on && !event.defaultPrevented) navigateToTab(route.key);
          };
          return (
            <Pressable
              key={t.name}
              accessibilityRole="tab"
              accessibilityLabel={t.title}
              accessibilityState={{ selected: on }}
              onPress={go}
              onLayout={(e) => {
                const { layout } = e.nativeEvent;
                setPlaces((all) => ({ ...all, [t.name]: layout }));
              }}
              style={styles.tab}
            >
              {t.icon ? <Sign icon={t.icon} on={on} /> : <Core on={on} />}
              <Word on={on}>{t.title}</Word>
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  );
}

const Word = ({ on, children }: { on: boolean; children: string }) => {
  const c = useColors();
  return (
    <Animated.Text
      numberOfLines={1}
      // Five words share one row, so they grow only a little with the phone's font size.
      maxFontSizeMultiplier={1.15}
      style={{
        color: on ? c.text : c.textMuted,
        fontFamily: FONTS[on ? "500" : "400"],
        fontSize: type.caption[0],
      }}
    >
      {children}
    </Animated.Text>
  );
};

/** The groove under the icon of where you are. It slides along. */
function Pill({ place }: { place: LayoutRectangle }) {
  const { well } = useDepth();
  const to = place.x + (place.width - PILL.width) / 2;
  const x = useSharedValue(to);
  useEffect(() => x.set(withTiming(to, { duration: motion.base, easing: EASE })), [x, to]);
  const slides = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <Animated.View pointerEvents="none" style={[well, styles.pill, { top: place.y + 7 }, slides]} />
  );
}

function Sign({ icon: Icon, on }: { icon: LucideIcon; on: boolean }) {
  const c = useColors();
  const up = useSharedValue(1);
  useEffect(() => {
    if (!on) return;
    up.set(0.75);
    up.set(withSpring(1, { damping: 11, stiffness: 260 }));
  }, [up, on]);
  const pops = useAnimatedStyle(() => ({ transform: [{ scale: up.get() }] }));
  return (
    <Animated.View style={[styles.sign, pops]}>
      <Icon size={20} color={on ? c.text : c.textMuted} />
    </Animated.View>
  );
}

/** ALITA in the middle, standing out of the dock. */
function Core({ on }: { on: boolean }) {
  const c = useColors();
  const key = useDepth().keys.raised;
  const online = useOnline();
  const ai = useUsage().data?.status.state;
  const off = !online || ai === "out_of_quota" || ai === "unavailable";
  return (
    <View style={styles.core}>
      <View
        style={[
          styles.knob,
          { backgroundColor: key.base, backgroundImage: key.face },
          {
            boxShadow: `${key.rim}, 0 ${on ? 1 : 3}px 0 ${key.side}, 0 5px 9px ${c.shadow}`,
            transform: [{ translateY: on ? 2 : 0 }],
          },
        ]}
      >
        <Orbit state={off ? "off" : "idle"} size={48} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingTop: 36,
    paddingHorizontal: 12,
  },
  dock: {
    flexDirection: "row",
    width: "100%",
    maxWidth: 480,
    borderRadius: 30,
    paddingHorizontal: 8,
  },
  tab: {
    flex: 1,
    minHeight: 66,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 7,
  },
  sign: { ...PILL, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  pill: { position: "absolute", left: 0, ...PILL, borderRadius: 16 },
  core: { height: 34, width: 62, alignItems: "center", justifyContent: "flex-end" },
  knob: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 3,
  },
});
