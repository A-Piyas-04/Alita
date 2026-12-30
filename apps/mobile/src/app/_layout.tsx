import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Montserrat_600SemiBold } from "@expo-google-fonts/montserrat/600SemiBold";
import { useIsRestoring } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { DialogsProvider } from "@/components/dialogs";
import { Talking } from "@/components/live";
import { Spreading } from "@/components/look";
import { Page } from "@/components/page";
import { Trouble } from "@/components/show";
import { ToastProvider } from "@/components/toast";
import { Button } from "@/components/ui";
import { useMe } from "@/lib/data";
import { useDevice } from "@/lib/device";
import { look, useSystemLook } from "@/lib/look";
import { watchPhone } from "@/lib/online";
import { useNotificationTaps, useReminders } from "@/lib/phone";
import { useWhereabouts } from "@/lib/place";
import { client, persistOptions } from "@/lib/query";
import { useRealtime } from "@/lib/realtime";
import { SessionProvider, signOut, useSession } from "@/lib/session";
import { hydrate } from "@/lib/stored";
import { useOutboxes } from "@/lib/sync";
import { ThemeContext, useColors, useScheme } from "@/lib/theme";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fonts, broken] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Montserrat_600SemiBold,
  });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void hydrate().then(() => setReady(true));
    return watchPhone();
  }, []);
  const theme = look.useValue();
  if (!ready || !(fonts || broken)) return null;
  return (
    <SafeAreaProvider>
      <ThemeContext value={theme}>
        <PersistQueryClientProvider
          client={client}
          persistOptions={persistOptions}
          // What was kept is shown at once and then checked: things change while the app is closed.
          onSuccess={() => client.invalidateQueries()}
        >
          <GestureHandlerRootView>
            <Spreading>
              <ToastProvider>
                <SessionProvider>
                  <Door />
                </SessionProvider>
              </ToastProvider>
            </Spreading>
          </GestureHandlerRootView>
        </PersistQueryClientProvider>
      </ThemeContext>
    </SafeAreaProvider>
  );
}

/** Nothing shows until it's clear which side of the door someone is on. */
function Door() {
  const restoring = useIsRestoring();
  const { status } = useSession();
  const inside = status === "in";
  const me = useMe(inside);
  const stuck = inside && !me.data && (me.isError || me.fetchStatus === "paused");
  const known = !restoring && (status === "out" || (inside && (me.data !== undefined || stuck)));
  useSystemLook();
  const theme = me.data?.theme;
  useEffect(() => {
    if (theme) look.write(theme);
  }, [theme]);
  useEffect(() => {
    if (known) void SplashScreen.hideAsync();
  }, [known]);

  const bar = <StatusBar style={useScheme() === "dark" ? "light" : "dark"} />;
  if (!known) return bar;
  if (stuck)
    return (
      <>
        {bar}
        <Page nested>
          <Trouble error={me.error} retry={() => void me.refetch()} />
          <Button look="bare" style={{ alignSelf: "flex-start" }} onPress={() => void signOut()}>
            Sign out
          </Button>
        </Page>
      </>
    );
  const onboarded = Boolean(me.data?.onboarded_at);
  return (
    <DialogsProvider>
      {bar}
      {inside && onboarded && <Running />}
      <Rooms inside={inside} onboarded={onboarded} />
      {inside && onboarded && <Talking />}
    </DialogsProvider>
  );
}

/** What goes on in the background while someone is signed in. */
function Running() {
  useRealtime();
  useWhereabouts();
  useDevice();
  useOutboxes();
  useReminders();
  useNotificationTaps();
  return null;
}

function Rooms({ inside, onboarded }: { inside: boolean; onboarded: boolean }) {
  const { bg } = useColors();
  return (
    // What lies deeper comes up from below, a detail comes in from the side. Going back undoes it.
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: bg },
        animation: "fade_from_bottom",
      }}
    >
      <Stack.Screen name="index" options={{ animation: "none" }} />
      <Stack.Protected guard={inside && onboarded}>
        <Stack.Screen name="(tabs)" options={{ animation: "none" }} />
        <Stack.Screen name="agents/index" />
        <Stack.Screen name="agents/[slug]" options={{ animation: "ios_from_right" }} />
        <Stack.Screen name="memory" />
        <Stack.Screen name="files" />
        <Stack.Screen name="work" />
        <Stack.Screen name="activity" />
        <Stack.Screen
          name="settings"
          options={({ route }) => ({
            animation:
              route.params && "tab" in route.params ? "ios_from_right" : "fade_from_bottom",
          })}
        />
      </Stack.Protected>
      <Stack.Protected guard={inside && !onboarded}>
        <Stack.Screen name="welcome" options={{ animation: "fade" }} />
      </Stack.Protected>
      <Stack.Protected guard={!inside}>
        <Stack.Screen name="sign-in" options={{ animation: "fade" }} />
      </Stack.Protected>
    </Stack>
  );
}
