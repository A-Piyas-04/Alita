import { type Device, ago, hasHands, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import { calls, useAction } from "@/lib/data";
import { deviceId, helps } from "@/lib/device";
import { Show } from "./show";
import { T } from "./text";
import { Button, Stack, Toggle } from "./ui";

/** Where someone is signed in, and what she may do there. */
export function Devices() {
  const list = useQuery({ queryKey: keys.devices, queryFn: calls.devices });
  const on = helps.useValue();
  return (
    <Stack gap={8}>
      <T weight="500">Your devices</T>
      <T size="label" tone="muted">
        I can hand a conversation from one to another. On the phone and in the desktop app I can
        also open things and set alarms, while ALITA is open there.
      </T>
      <Toggle
        label="Help on this phone"
        hint="Open apps, pages and the map, set alarms and timers, and fill in a number for you to call."
        on={on}
        set={(to) => helps.write(to)}
      />
      <Show query={list} lines={2}>
        {(all) => all.map((d) => <One key={d.id} device={d} />)}
      </Show>
    </Stack>
  );
}

function One({ device: d }: { device: Device }) {
  const forget = useAction(() => calls.dropDevice(d.id), { refresh: ["devices"] });
  const here = d.id === deviceId();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 }}>
      <View style={{ flex: 1 }}>
        <T numberOfLines={1}>{d.name ?? "A phone"}</T>
        <T size="label" tone="muted">
          {here ? "This one" : `Last seen ${ago(d.here_at ?? d.last_seen_at)}`}. {hasHands(d.can)}
        </T>
      </View>
      {!here && (
        <Button small busy={forget.isPending} onPress={() => forget.mutate()}>
          Forget
        </Button>
      )}
    </View>
  );
}
