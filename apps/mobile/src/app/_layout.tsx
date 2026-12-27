import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useColors, useScheme } from "@/lib/theme";

export default function RootLayout() {
  const colors = useColors();
  return (
    <SafeAreaProvider>
      <StatusBar style={useScheme() === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
    </SafeAreaProvider>
  );
}
