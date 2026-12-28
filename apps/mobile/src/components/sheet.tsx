import {
  type ComponentRef,
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  BackHandler,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { X } from "@/components/icons";
import { EASE, LEAVE } from "@/lib/motion";
import { motion, radius, useColors, useDepth } from "@/lib/theme";
import { T } from "./text";
import { IconButton } from "./ui";

interface SheetProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** For content that scrolls by itself. */
  fixed?: boolean;
}
type Layer = SheetProps & { id: string; leaving: boolean };

const Host = createContext<{
  put: (id: string, sheet: SheetProps) => void;
  drop: (id: string) => void;
}>({ put: () => undefined, drop: () => undefined });

/** Everything that opens on top. The back button, a pull down, the shade and the cross close it. */
export function Sheet(sheet: SheetProps) {
  const id = useId();
  const { put, drop } = use(Host);
  useLayoutEffect(() => put(id, sheet));
  useLayoutEffect(() => () => drop(id), [id, drop]);
  return null;
}

/**
 * Sheets are drawn here, above the app. That way they can also leave: what was closed stays until
 * it's back below the edge. The app behind sinks a little while one is open.
 */
export function SheetHost({ children }: { children: React.ReactNode }) {
  const c = useColors();
  const [layers, setLayers] = useState<Layer[]>([]);
  const put = useCallback(
    (id: string, sheet: SheetProps) =>
      setLayers((all) => {
        const layer = { ...sheet, id, leaving: false };
        return all.some((l) => l.id === id)
          ? all.map((l) => (l.id === id ? layer : l))
          : [...all, layer];
      }),
    [],
  );
  const drop = useCallback(
    (id: string) => setLayers((all) => all.map((l) => (l.id === id ? { ...l, leaving: true } : l))),
    [],
  );
  const [host] = useState({ put, drop });
  const gone = (id: string) => setLayers((all) => all.filter((l) => l.id !== id || !l.leaving));
  const open = layers.some((l) => !l.leaving);
  const back = useDerivedValue(() =>
    withTiming(open ? 1 : 0, { duration: open ? motion.slow : motion.base, easing: EASE }),
  );
  const sinks = useAnimatedStyle(() => ({
    borderRadius: back.get() * radius.sheet,
    transform: [
      { perspective: 1200 },
      { translateY: back.get() * -10 },
      { rotateX: `${back.get() * 3}deg` },
      { scale: 1 - back.get() * 0.07 },
    ],
  }));
  return (
    <Host value={host}>
      <View style={[styles.fill, { backgroundColor: c.side }]}>
        <Animated.View
          style={[styles.app, sinks]}
          // It moves as one picture instead of being drawn again for every frame.
          renderToHardwareTextureAndroid={layers.length > 0}
          importantForAccessibility={open ? "no-hide-descendants" : "auto"}
        >
          {children}
        </Animated.View>
        {layers.map((l, i) => (
          <Drawer
            key={l.id}
            {...l}
            top={!layers.slice(i + 1).some((x) => !x.leaving)}
            onGone={() => gone(l.id)}
          />
        ))}
      </View>
    </Host>
  );
}

function Drawer({
  title,
  onClose,
  children,
  fixed,
  leaving,
  top,
  onGone,
}: Layer & { top: boolean; onGone: () => void }) {
  const c = useColors();
  const { float } = useDepth();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const inside = { paddingHorizontal: 20, paddingBottom: 20 + insets.bottom };
  const here = useSharedValue(0);
  const pull = useSharedValue(0);
  const last = useRef({ onClose, onGone });
  useEffect(() => {
    last.current = { onClose, onGone };
  });
  useEffect(() => {
    const over = () => last.current.onGone();
    here.set(
      withTiming(
        leaving ? 0 : 1,
        leaving
          ? { duration: motion.base, easing: LEAVE }
          : { duration: motion.slow, easing: EASE },
        () => {
          if (leaving) scheduleOnRN(over);
        },
      ),
    );
  }, [here, leaving]);
  useEffect(() => {
    if (leaving || !top) return;
    const pressed = BackHandler.addEventListener("hardwareBackPress", () => {
      last.current.onClose();
      return true;
    });
    return () => pressed.remove();
  }, [leaving, top]);
  // Screen readers go to what just opened, not on with what's behind it.
  const heading = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const later = setTimeout(() => {
      if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
    }, motion.slow);
    return () => clearTimeout(later);
  }, []);
  const drag = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((e) => {
      pull.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      if (e.translationY > 120 || e.velocityY > 900) scheduleOnRN(onClose);
      else pull.set(withSpring(0, { damping: 22, stiffness: 260 }));
    });
  const rises = useAnimatedStyle(() => ({
    transform: [
      { perspective: 1100 },
      { translateY: (1 - here.get()) * height * 0.75 + pull.get() },
      { rotateX: `${(1 - here.get()) * -16}deg` },
    ],
  }));
  const shade = useAnimatedStyle(() => ({
    opacity: here.get() * 0.58 * interpolate(pull.get(), [0, 400], [1, 0.3], Extrapolation.CLAMP),
  }));
  return (
    <KeyboardAvoidingView
      behavior="padding"
      pointerEvents={leaving ? "none" : "auto"}
      importantForAccessibility={leaving || !top ? "no-hide-descendants" : "auto"}
      style={[StyleSheet.absoluteFill, { justifyContent: "flex-end", paddingTop: insets.top + 24 }]}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
      >
        <Animated.View style={[styles.fill, { backgroundColor: "black" }, shade]} />
      </Pressable>
      <Animated.View accessibilityViewIsModal style={[float, styles.sheet, rises]}>
        <GestureDetector gesture={drag}>
          <View>
            <View style={[styles.grip, { backgroundColor: c.border }]} />
            <View style={styles.head}>
              <View ref={heading} accessible accessibilityRole="header" style={styles.title}>
                <T display size="title">
                  {title}
                </T>
              </View>
              <IconButton icon={X} label="Close" onPress={onClose} />
            </View>
          </View>
        </GestureDetector>
        {fixed ? (
          <View style={[inside, { flexShrink: 1 }]}>{children}</View>
        ) : (
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={inside}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        )}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  app: { flex: 1, overflow: "hidden" },
  // What the keyboard leaves is the most it can have. The rest scrolls.
  sheet: { flexShrink: 1, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  grip: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, marginTop: 10 },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 16,
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 4,
    paddingBottom: 8,
  },
  title: { flex: 1, paddingTop: 10 },
});
