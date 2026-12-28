import { type Thinking, thinkingWords } from "@alita/api-client";
import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { SAID } from "@/lib/motion";
import { Orbit } from "../orbit";
import { T } from "../text";

const secondsSince = (then: string) =>
  Math.max(0, Math.floor((Date.now() - Date.parse(then)) / 1000));

/** Stands where the answer will be. The seconds show that something is happening. */
export function ThinkingRow({ thinking: { since, harder } }: { thinking: Thinking }) {
  const [seconds, setSeconds] = useState(() => secondsSince(since));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(secondsSince(since)), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const { doing, more } = thinkingWords(harder, seconds);
  return (
    <Animated.View
      entering={SAID.hers}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 }}
    >
      <Orbit state="thinking" size={36} />
      <View
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={`ALITA: ${doing}. ${more ?? ""}`}
        style={{ flex: 1 }}
      >
        <T weight="500">
          {doing}
          {seconds >= 3 && (
            <T tone="muted" num>
              {`  ${seconds} s`}
            </T>
          )}
        </T>
        {more && (
          <T size="label" tone="muted">
            {more}
          </T>
        )}
      </View>
    </Animated.View>
  );
}
