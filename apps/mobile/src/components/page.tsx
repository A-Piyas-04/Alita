import { router } from "expo-router";
import { ChevronLeft } from "@/components/icons";
import type { ComponentRef, Ref } from "react";
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useColors } from "@/lib/theme";
import { StatusBanner } from "./status";
import { T } from "./text";
import { IconButton } from "./ui";

/** Below the status bar, with the one line that says when something doesn't work. */
export function Screen({ children, nested }: { children: React.ReactNode; nested?: boolean }) {
  const c = useColors();
  return (
    <SafeAreaView
      edges={nested ? ["top", "bottom", "left", "right"] : ["top", "left", "right"]}
      style={{ flex: 1, backgroundColor: c.bg }}
    >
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
  return (
    <Screen nested={nested}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={ref}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: room }}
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
      style={{ flexGrow: 1, flexShrink: 1, marginLeft: nested ? -6 : 0 }}
    >
      {children}
    </T>
    {action}
  </View>
);
