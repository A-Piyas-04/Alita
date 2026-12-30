import { router, useIsFocused } from "expo-router";
import { ChevronLeft } from "@/components/icons";
import {
  type ComponentRef,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrolledByVoice } from "@/lib/scroll";
import { DOCK, useColors } from "@/lib/theme";
import { StatusBanner } from "./status";
import { Table } from "./surface";
import { T } from "./text";
import { IconButton } from "./ui";

const MOVES = 420;
/** While a screen comes or goes it is one picture, so its shadows aren't drawn for every frame. */
function useMoving() {
  const here = useIsFocused();
  const [now, setNow] = useState({ here, moving: false });
  if (now.here !== here) setNow({ here, moving: true });
  useEffect(() => {
    if (!now.moving) return;
    const done = setTimeout(() => setNow((n) => ({ ...n, moving: false })), MOVES);
    return () => clearTimeout(done);
  }, [now]);
  return now.moving;
}

/**
 * Below the status bar, with the one line that says when something doesn't work. The screens on the
 * dock share one table. A nested one brings its own, because it slides over them.
 */
export function Screen({ children, nested }: { children: React.ReactNode; nested?: boolean }) {
  const moving = useMoving();
  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      renderToHardwareTextureAndroid={moving}
      style={{ flex: 1 }}
    >
      {nested && <Table />}
      <StatusBanner />
      {children}
    </SafeAreaView>
  );
}

export type Scroller = ComponentRef<typeof ScrollView>;

export interface Refresh {
  busy: boolean;
  run: () => void;
}

/** The scrolling measure most screens use. Pulling down asks the server again. */
export function Page({
  children,
  nested,
  refresh,
  ref,
  room = 40,
}: {
  children: React.ReactNode;
  nested?: boolean;
  refresh?: Refresh;
  ref?: Ref<Scroller>;
  /** What to leave free at the end, for something that floats there. */
  room?: number;
}) {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const view = useRef<Scroller>(null);
  useImperativeHandle(ref, () => view.current!, []);
  const scrolled = useScrolledByVoice(view);
  return (
    <Screen nested={nested}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={view}
          onScroll={scrolled}
          scrollEventThrottle={64}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: room + bottom + (nested ? 0 : DOCK),
          }}
          refreshControl={
            refresh && (
              <RefreshControl
                refreshing={refresh.busy}
                onRefresh={refresh.run}
                colors={[c.text]}
                progressBackgroundColor={c.surfaceRaised}
              />
            )
          }
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export const back = () => (router.canGoBack() ? router.back() : router.replace("/today"));

export const Title = ({
  children,
  action,
  nested,
}: {
  children: string;
  action?: React.ReactNode;
  nested?: boolean;
}) => (
  <View
    style={{
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 8,
      minHeight: 48,
      marginBottom: 20,
    }}
  >
    {nested && (
      <View style={{ marginLeft: -14 }}>
        <IconButton icon={ChevronLeft} size={24} label="Back" tone="text" onPress={back} />
      </View>
    )}
    <T
      display
      size="title"
      accessibilityRole="header"
      // Large text moves the buttons to a line of their own before it breaks a word.
      style={{ flexGrow: 1, flexShrink: nested ? 1 : 0, marginLeft: nested ? -6 : 0 }}
    >
      {children}
    </T>
    {action}
  </View>
);
