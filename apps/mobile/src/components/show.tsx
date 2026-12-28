import { ApiError, messageOf, offlineError } from "@alita/api-client";
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { ARRIVES, FADES } from "@/lib/motion";
import { T } from "./text";
import { Button, Loading } from "./ui";

/** Loading, trouble or the data. Old data beats an error: the banner already says we're offline. */
export function Show<D>({
  query,
  lines,
  label,
  children,
}: {
  query: UseQueryResult<D>;
  lines?: number;
  label?: string;
  children: (data: D) => React.ReactNode;
}) {
  // What was there from the start just stands there. What had to come, arrives.
  const [waited] = useState(query.data === undefined);
  if (query.data !== undefined)
    return (
      <Animated.View entering={waited ? ARRIVES : undefined}>{children(query.data)}</Animated.View>
    );
  const retry = () => void query.refetch();
  if (query.isError) return <Trouble error={query.error} retry={retry} />;
  if (query.fetchStatus === "paused") return <Trouble error={offlineError()} retry={retry} />;
  return (
    <Animated.View exiting={FADES}>
      <Loading lines={lines} label={label} />
    </Animated.View>
  );
}

export function Trouble({ error, retry }: { error: unknown; retry: () => void }) {
  const final = error instanceof ApiError && (error.status === 403 || error.status === 404);
  return (
    <View style={{ paddingVertical: 32, gap: 16, alignItems: "flex-start" }}>
      <T accessibilityLiveRegion="polite">{messageOf(error)}</T>
      {!final && <Button onPress={retry}>Try again</Button>}
    </View>
  );
}
