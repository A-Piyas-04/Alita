import { type BottomTabNavigationOptions, Tabs } from "expo-router/js-tabs";
import { type Animated, Easing, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { Dock, TABS } from "@/components/dock";
import { Table } from "@/components/surface";
import { motion } from "@/lib/theme";

type Range = Parameters<Animated.Value["interpolate"]>[0];

/** Neighbours stand side by side, like faces of one block that turns. */
const turns: NonNullable<BottomTabNavigationOptions["sceneStyleInterpolator"]> = ({
  current: { progress },
}) => {
  const between = (outputRange: number[] | string[]) =>
    progress.interpolate({ inputRange: [-1, 0, 1], outputRange } as Range);
  return {
    sceneStyle: {
      opacity: between([0, 1, 0]),
      transform: [
        { perspective: 1100 },
        { translateX: between([-90, 0, 90]) },
        { rotateY: between(["-16deg", "0deg", "16deg"]) },
        { scale: between([0.95, 1, 0.95]) },
      ],
    },
  };
};

export default function TabsLayout() {
  const still = useReducedMotion();
  return (
    <View style={{ flex: 1 }}>
      <Table />
      <Tabs
        // Taking them off the screen would leave the Orbit blank for a moment on the way back.
        detachInactiveScreens={false}
        tabBar={(props) => <Dock {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: "transparent" },
          animation: still ? "none" : "shift",
          sceneStyleInterpolator: still ? undefined : turns,
          transitionSpec: {
            animation: "timing",
            config: { duration: motion.base + 60, easing: Easing.bezier(0.2, 0, 0, 1) },
          },
        }}
      >
        {TABS.map(({ name, title }) => (
          <Tabs.Screen key={name} name={name} options={{ title }} />
        ))}
      </Tabs>
    </View>
  );
}
