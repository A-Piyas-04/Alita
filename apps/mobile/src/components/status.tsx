import { keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import Animated from "react-native-reanimated";
import { calls } from "@/lib/data";
import { useOnline } from "@/lib/online";
import { DROPS, RISES } from "@/lib/motion";
import { radius, useDepth } from "@/lib/theme";
import { T } from "./text";

export const useUsage = () =>
  useQuery({ queryKey: keys.usage, queryFn: calls.usage, staleTime: 60_000 });

/** One line at the top when ALITA can't do everything she normally can. */
export function StatusBanner() {
  const { well } = useDepth();
  const online = useOnline();
  const ai = useUsage().data?.status;
  const text = !online
    ? "You're offline. You can read what's here, and messages will send when you're back."
    : ai && ai.state !== "ready"
      ? ai.message
      : null;
  if (!text) return null;
  return (
    <Animated.View
      entering={RISES}
      exiting={DROPS}
      style={[
        well,
        {
          marginHorizontal: 16,
          marginTop: 6,
          borderRadius: radius.control,
          paddingHorizontal: 16,
          paddingVertical: 8,
        },
      ]}
    >
      <T size="label" tone="muted" style={{ textAlign: "center" }} accessibilityLiveRegion="polite">
        {text}
      </T>
    </Animated.View>
  );
}
