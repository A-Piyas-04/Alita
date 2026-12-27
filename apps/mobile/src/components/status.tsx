import { keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { calls } from "@/lib/data";
import { useOnline } from "@/lib/online";
import { useColors } from "@/lib/theme";
import { T } from "./text";

export const useUsage = () =>
  useQuery({ queryKey: keys.usage, queryFn: calls.usage, staleTime: 60_000 });

/** One line at the top when ALITA can't do everything she normally can. */
export function StatusBanner() {
  const c = useColors();
  const online = useOnline();
  const ai = useUsage().data?.status;
  const text = !online
    ? "You're offline. You can read what's here, and messages will send when you're back."
    : ai && ai.state !== "ready"
      ? ai.message
      : null;
  if (!text) return null;
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderBottomWidth: 1,
        borderColor: c.border,
        paddingHorizontal: 20,
        paddingVertical: 10,
      }}
    >
      <T size="label" tone="muted" style={{ textAlign: "center" }} accessibilityLiveRegion="polite">
        {text}
      </T>
    </View>
  );
}
