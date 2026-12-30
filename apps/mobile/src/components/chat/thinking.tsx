import { type Specialist, type Thinking, keys, teamNow, thinkingWords } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { calls } from "@/lib/data";
import { APPEARS, SAID } from "@/lib/motion";
import { useColors, useDepth } from "@/lib/theme";
import { Check } from "../icons";
import { Orbit } from "../orbit";
import { T } from "../text";
import { Wrap } from "../ui";

const secondsSince = (then: string) =>
  Math.max(0, Math.floor((Date.now() - Date.parse(then)) / 1000));

/** Everyone who has been asked about this message so far. */
function useTeam(): readonly Specialist[] {
  const working = useQuery({
    queryKey: [...keys.runs, "working"],
    queryFn: calls.working,
    refetchInterval: 1_500,
    staleTime: 0,
    gcTime: 0,
  }).data;
  const [team, setTeam] = useState<readonly Specialist[]>([]);
  const now = working ? teamNow(team, working) : team;
  if (now !== team) setTeam(now);
  return now;
}

/** Stands where the answer will be. The seconds show that something is happening. */
export function ThinkingRow({ thinking: { since, harder, step } }: { thinking: Thinking }) {
  const [seconds, setSeconds] = useState(() => secondsSince(since));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(secondsSince(since)), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const team = useTeam();
  const { doing, more } = thinkingWords(harder, seconds, team, step);
  return (
    <Animated.View
      entering={SAID.hers}
      style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 4 }}
    >
      <Orbit state="thinking" size={36} />
      <View
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={`ALITA: ${doing}. ${more ?? ""} ${team.map((s) => s.name).join(", ")}`}
        style={{ flex: 1, paddingTop: 6 }}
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
        {team.length > 0 && (
          <Wrap style={{ paddingTop: 8 }}>
            {team.map((s) => (
              <Looking key={s.slug} name={s.name} done={s.done} />
            ))}
          </Wrap>
        )}
      </View>
    </Animated.View>
  );
}

/** Somebody is on it. */
function Busy({ color }: { color: string }) {
  const glow = useSharedValue(0.25);
  useEffect(() => {
    glow.set(withRepeat(withTiming(1, { duration: 1100 }), -1, true));
    return () => cancelAnimation(glow);
  }, [glow]);
  const style = useAnimatedStyle(() => ({ opacity: glow.get() }));
  return (
    <Animated.View
      style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }, style]}
    />
  );
}

function Looking({ name, done }: { name: string; done: boolean }) {
  const c = useColors();
  const { well } = useDepth();
  return (
    <Animated.View
      entering={APPEARS}
      style={[
        well,
        {
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: 32,
          paddingHorizontal: 12,
          borderRadius: 16,
        },
      ]}
    >
      {done ? <Check size={12} color={c.text} /> : <Busy color={c.textMuted} />}
      <T size="caption" tone={done ? "text" : "muted"}>
        {name}
      </T>
    </Animated.View>
  );
}
